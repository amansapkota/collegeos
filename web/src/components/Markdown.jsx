import { Fragment } from 'react';

// A deliberately small Markdown renderer for AI answers: headings, lists,
// bold, italics, inline and fenced code, links. It builds React elements
// directly, so model output can never inject HTML or script.

function inline(text, keyBase) {
  const out = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\((https?:\/\/[^)\s]+)\))/g;
  let last = 0;
  let m;
  let i = 0;
  while ((m = pattern.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    const key = `${keyBase}-${i += 1}`;
    if (token.startsWith('`')) {
      out.push(<code key={key} className="rounded bg-ink-100 px-1 py-0.5 font-mono text-[0.85em] dark:bg-ink-800">{token.slice(1, -1)}</code>);
    } else if (token.startsWith('**')) {
      out.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('[')) {
      const label = token.slice(1, token.indexOf(']'));
      out.push(<a key={key} href={m[2]} target="_blank" rel="noreferrer noopener" className="link">{label}</a>);
    } else {
      out.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function Markdown({ text }) {
  const lines = String(text || '').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith('```')) {
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) { code.push(lines[i]); i += 1; }
      i += 1;
      blocks.push(
        <pre key={`b${i}`} className="my-2 overflow-x-auto rounded-lg bg-ink-900 p-3 font-mono text-xs text-ink-100">
          {code.join('\n')}
        </pre>,
      );
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push(<p key={`b${i}`} className="mb-1 mt-3 font-semibold text-ink-900 dark:text-white">{inline(heading[2], `h${i}`)}</p>);
      i += 1;
      continue;
    }

    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''));
        i += 1;
      }
      const List = ordered ? 'ol' : 'ul';
      blocks.push(
        <List key={`b${i}`} className={`my-1.5 space-y-1 pl-5 ${ordered ? 'list-decimal' : 'list-disc'}`}>
          {items.map((it, n) => <li key={n}>{inline(it, `l${i}-${n}`)}</li>)}
        </List>,
      );
      continue;
    }

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,4}\s|```|\s*([-*]|\d+\.)\s+)/.test(lines[i])) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`b${i}`} className="my-1.5 leading-relaxed">
        {para.map((p, n) => <Fragment key={n}>{n > 0 && <br />}{inline(p, `p${i}-${n}`)}</Fragment>)}
      </p>,
    );
  }

  return <div className="text-sm">{blocks}</div>;
}
