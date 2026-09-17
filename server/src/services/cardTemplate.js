'use strict';
// What can appear on an ID card, and what the college has chosen to put there.
//
// The card used to print a fixed set of details whether they suited the
// institution or not. This is the catalogue instead: the office picks the
// lines for the front and the back, and everything - the PDF, the preview in
// the browser, the editor - reads the same list, so they cannot drift apart.

const FIELDS = {
  student: [
    { key: 'admission_no', label: 'Admission no.', editable: false },
    { key: 'roll_no', label: 'Roll no.', editable: true, table: 'students', column: 'roll_no' },
    { key: 'program', label: 'Programme', editable: false },
    { key: 'batch_section', label: 'Batch / section', editable: false },
    { key: 'dob', label: 'Date of birth', editable: true, table: 'students', column: 'dob', type: 'date' },
    { key: 'blood_group', label: 'Blood group', editable: true, table: 'students', column: 'blood_group' },
    { key: 'phone', label: 'Phone', editable: true, table: 'users', column: 'phone' },
    { key: 'email', label: 'Email', editable: true, table: 'users', column: 'email' },
    { key: 'address', label: 'Address', editable: true, table: 'students', column: 'address_current' },
    { key: 'emergency_contact', label: 'Emergency contact', editable: true, table: 'students', column: 'emergency_contact' },
    { key: 'guardian', label: 'Guardian', editable: false },
    { key: 'valid_until', label: 'Valid until', editable: false },
  ],
  staff: [
    { key: 'employee_id', label: 'Employee no.', editable: false },
    { key: 'designation', label: 'Designation', editable: true, table: 'staff', column: 'designation' },
    { key: 'department', label: 'Department', editable: false },
    { key: 'staff_type', label: 'Staff type', editable: false },
    { key: 'join_date', label: 'Joined', editable: true, table: 'staff', column: 'join_date', type: 'date' },
    { key: 'dob', label: 'Date of birth', editable: true, table: 'staff', column: 'dob', type: 'date' },
    { key: 'phone', label: 'Phone', editable: true, table: 'users', column: 'phone' },
    { key: 'email', label: 'Email', editable: true, table: 'users', column: 'email' },
    { key: 'address', label: 'Address', editable: true, table: 'staff', column: 'address' },
    { key: 'valid_until', label: 'Valid until', editable: false },
  ],
};

const DEFAULTS = {
  size: 'cr80',
  custom_size: null,
  background: { front: null, back: null },
  two_sided: true,
  accent: '#002267',
  show_photo: true,
  show_qr: true,
  front_fields: {
    student: ['admission_no', 'program', 'batch_section'],
    staff: ['employee_id', 'designation', 'department'],
  },
  back_fields: {
    student: ['dob', 'blood_group', 'phone', 'address', 'emergency_contact'],
    staff: ['dob', 'phone', 'email', 'address'],
  },
  signatory: 'Principal',
  back_note: 'This card remains the property of the college and must be produced on demand. '
    + 'It is not transferable. If found, please return it to the address below.',
};

const fmtDate = (d) => (d
  ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  : null);

// Turns a card row into the label/value pairs the template asked for.
function valueFor(card, key) {
  const staff = card.holder_type === 'staff';
  switch (key) {
    case 'admission_no': return card.admission_no;
    case 'roll_no': return card.roll_no;
    // A card line is one line: a long programme name would be cut mid-word,
    // so the short code is used when there is one and the name will not fit.
    case 'program': {
      const name = card.program_name;
      if (name && name.length > 26 && card.program_code) return card.program_code;
      return name || card.program_code;
    }
    case 'batch_section': return [card.batch_name, card.section_name].filter(Boolean).join(' · ');
    case 'employee_id': return card.employee_id;
    case 'designation': return card.designation;
    case 'department': return card.department_name;
    case 'staff_type': return card.staff_type ? String(card.staff_type).replace(/_/g, ' ') : null;
    case 'join_date': return fmtDate(card.join_date);
    case 'dob': return fmtDate(staff ? card.staff_dob : card.dob);
    case 'blood_group': return card.blood_group;
    case 'phone': return card.phone;
    case 'email': return card.email;
    case 'address': return staff ? card.staff_address : card.address_current;
    case 'emergency_contact': return card.emergency_contact;
    case 'guardian': return card.guardian_name;
    case 'valid_until': return card.valid_until ? fmtDate(card.valid_until) : 'While enrolled';
    default: return null;
  }
}

function labelFor(holderType, key) {
  const found = (FIELDS[holderType] || FIELDS.student).find((f) => f.key === key);
  return found ? found.label : key;
}

// Only the lines that actually have a value are printed: an empty "Blood
// group" line on a card looks like a mistake, because it is one.
function linesFor(card, keys) {
  const type = card.holder_type === 'staff' ? 'staff' : 'student';
  return (keys || [])
    .map((key) => ({ key, label: labelFor(type, key), value: valueFor(card, key) }))
    .filter((line) => line.value !== null && line.value !== undefined && String(line.value).trim() !== '');
}

// The college's chosen template, with the defaults filled in for anything it
// has not set.
async function load(settings) {
  // Required here rather than at the top: cardLayout reads this module's
  // field catalogue, so importing it up there would be circular.
  // eslint-disable-next-line global-require
  const layout = require('./cardLayout');
  const get = async (key, fallback) => {
    const v = await settings.get(`idcard.${key}`, null);
    return v === null || v === undefined || v === '' ? fallback : v;
  };
  const list = async (key, fallback) => {
    const v = await get(key, null);
    if (Array.isArray(v)) return v.filter((k) => typeof k === 'string');
    return fallback;
  };
  const front = {
    student: await list('front_fields_student', DEFAULTS.front_fields.student),
    staff: await list('front_fields_staff', DEFAULTS.front_fields.staff),
  };
  const back = {
    student: await list('back_fields_student', DEFAULTS.back_fields.student),
    staff: await list('back_fields_staff', DEFAULTS.back_fields.staff),
  };
  const cardSize = layout.size(await get('size', DEFAULTS.size), await get('custom_size', null));

  // A saved layout wins; without one, a starting layout is built from the
  // chosen fields, so a college that never opens the canvas still gets a
  // sensible card and an upgrade changes nothing they can see.
  const layoutFor = async (side, type) => {
    const saved = layout.sanitise(await get(`layout_${side}_${type}`, null), type);
    if (saved && saved.length) return saved;
    return layout.defaultLayout(side, type, (side === 'front' ? front : back)[type], cardSize);
  };

  return {
    size: cardSize,
    sizes: layout.SIZES,
    background: {
      front: await get('bg_front', null),
      back: await get('bg_back', null),
    },
    layout: {
      front: { student: await layoutFor('front', 'student'), staff: await layoutFor('front', 'staff') },
      back: { student: await layoutFor('back', 'student'), staff: await layoutFor('back', 'staff') },
    },
    two_sided: (await get('two_sided', DEFAULTS.two_sided)) !== false,
    accent: await get('accent', DEFAULTS.accent),
    show_photo: (await get('show_photo', DEFAULTS.show_photo)) !== false,
    show_qr: (await get('show_qr', DEFAULTS.show_qr)) !== false,
    signatory: await get('signatory', DEFAULTS.signatory),
    back_note: await get('back_note', DEFAULTS.back_note),
    front_fields: front,
    back_fields: back,
  };
}

module.exports = {
  FIELDS, DEFAULTS, load, linesFor, valueFor, labelFor, fmtDate,
};
