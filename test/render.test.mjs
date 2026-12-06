// The renderer against hostile input: no raw HTML, no event attributes, no script or data links, no style attributes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderInline, renderMarkdown, safeHref } from '../src/render.js';

const HOSTILE = [
  '<script>alert(1)</script>',
  '<SCRIPT SRC=https://evil.example/x.js></SCRIPT>',
  '<img src=x onerror=alert(1)>',
  '<a href="javascript:alert(1)">x</a>',
  '<iframe src="https://evil.example"></iframe>',
  '<div style="background:url(javascript:alert(1))">x</div>',
  '<svg onload=alert(1)>',
  '<details open ontoggle=alert(1)>',
  '[x](javascript:alert(1))',
  '[x](JaVaScRiPt:alert(1))',
  '[x]( javascript:alert(1) )',
  '[x](<javascript:alert(1)>)',
  '[x](java&#x09;script:alert(1))',
  '[x](java&#115;cript:alert(1))',
  '[x](&#106;avascript:alert(1))',
  '[x](%6Aavascript:alert(1))',
  '[x](vbscript:msgbox(1))',
  '[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
  '[x](DATA:text/html,<script>alert(1)</script>)',
  '[x](file:///etc/passwd)',
  '[x](javascript&colon;alert(1))',
  '[x](\\javascript:alert(1))',
  '<javascript:alert(1)>',
  '<data:text/html,hi>',
  '![x](javascript:alert(1))',
  '![x](https://evil.example/track.png)',
  '[x][r]\n\n[r]: javascript:alert(1)',
  '[x][r]\n\n[r]: data:text/html,hi',
  '[x](https://ok.example "a\\" onmouseover=\\"alert(1)")',
  '[x](https://ok.example \'" onclick="alert(1)\')',
  '```"><script>alert(1)</script>\ncode\n```',
  '``` onload=alert(1)\ncode\n```',
  '| a |\n|---|\n| <img src=x onerror=alert(1)> |',
  '# <script>alert(1)</script>',
  '[<img src=x onerror=alert(1)>](https://ok.example)',
  'javascript:alert(1)',
  'www.example.com/"onmouseover="alert(1)',
];

const OK_TAGS = new Set(['p', 'a', 'em', 'strong', 'code', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li',
  'blockquote', 'hr', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 's']);
const OK_ATTRS = new Set(['href', 'id', 'title', 'class', 'rel', 'start']);

function checkHtml(out, input) {
  for (const m of out.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g)) {
    const [, tag, rest] = m;
    assert.ok(OK_TAGS.has(tag.toLowerCase()), `tag <${tag}> from ${JSON.stringify(input)}`);
    for (const a of rest.matchAll(/\s([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:="([^"]*)")?/g)) {
      const name = a[1].toLowerCase();
      assert.ok(OK_ATTRS.has(name), `attribute ${name} from ${JSON.stringify(input)}: ${out}`);
      if (name === 'href') {
        assert.match(a[2], /^(https?:|mailto:|tel:|\/|#|\?|[a-z0-9.%_-]+(\/|$))/i, `href ${a[2]} from ${JSON.stringify(input)}`);
        assert.ok(!/^\s*(javascript|data|vbscript|file):/i.test(decodeURIComponent(a[2])), `href ${a[2]}`);
      }
      if (name === 'class') assert.match(a[2], /^(ta-(left|right|center)|language-[^\s"<>]*)$/, `class ${a[2]}`);
    }
  }
  assert.ok(!/<script/i.test(out), `script from ${JSON.stringify(input)}`);
}

test('hostile inputs render to safe HTML (block and inline)', () => {
  for (const input of HOSTILE) {
    checkHtml(renderMarkdown(input), input);
    checkHtml(renderInline(input), input);
  }
});

test('ordinary Markdown still renders', () => {
  const out = renderMarkdown('# Call\n\n**Bold** and *it*, [site](https://example.com), [mail](mailto:a@example.com), ' +
    '[phone](tel:+6560000000), [here](/leave-and-call#deadlines), [top](#call)\n\n- one\n- two\n\n| a | b |\n|:-:|--:|\n| 1 | 2 |');
  assert.match(out, /<h1 id="call">Call<\/h1>/);
  assert.match(out, /<strong>Bold<\/strong>/);
  assert.match(out, /<a href="https:\/\/example\.com" rel="noopener noreferrer">site<\/a>/);
  assert.match(out, /href="mailto:a@example\.com"/);
  assert.match(out, /href="tel:\+6560000000"/);
  assert.match(out, /href="\/leave-and-call#deadlines"/);
  assert.match(out, /href="#call"/);
  assert.match(out, /<th class="ta-center">a<\/th>/);
  assert.match(out, /<td class="ta-right">2<\/td>/);
  assert.ok(!/style=/.test(out));
});

test('heading ids are unique and plain', () => {
  const out = renderMarkdown('## Night call\n\n## Night call\n\n## Ünïcode & more!\n\n## ***');
  assert.match(out, /id="night-call"/);
  assert.match(out, /id="night-call-2"/);
  assert.match(out, /id="unicode-more"/);
});

test('safeHref: the allow-list', () => {
  for (const ok of ['https://a.example', 'http://a.example', 'mailto:x@example.com', 'tel:+65', '/p', '#s', '?q=1', 'page', 'a/b:c'])
    assert.equal(safeHref(ok), true, ok);
  for (const bad of ['javascript:x', 'JAVASCRIPT:x', 'data:x', 'vbscript:x', 'file:x', 'ftp://x', ' javascript:x',
    'java\tscript:x', '\\\\evil', 'a:b', '%6Aavascript:x', '', 'blob:https://a'])
    assert.equal(safeHref(bad), false, JSON.stringify(bad));
});
