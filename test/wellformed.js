// Shared by the card tests.

import assert from "node:assert/strict";

// Minimal XML well-formedness check: balanced tags, quoted attributes, no
// raw '<' or stray '&' in text, single <svg> root.
export function assertWellFormedSvg(svg) {
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), "svg root first");
  assert.ok(svg.trimEnd().endsWith("</svg>"), "ends with </svg>");
  const stack = [];
  const tagRe = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/y;
  const entityRe = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/y;
  let i = 0, roots = 0;
  while (i < svg.length) {
    const ch = svg[i];
    if (ch === "<") {
      tagRe.lastIndex = i;
      const m = tagRe.exec(svg);
      assert.ok(m, `malformed tag at ${i}: ${svg.slice(i, i + 40)}`);
      const [, close, name, attrs, self] = m;
      for (const a of attrs.matchAll(/&[^;]*;?/g)) {
        entityRe.lastIndex = 0;
        assert.ok(entityRe.exec(a[0]), `bad entity in attribute: ${a[0]}`);
      }
      if (close) assert.equal(stack.pop(), name, `mismatched </${name}>`);
      else if (!self) { if (!stack.length) roots++; stack.push(name); }
      else if (!stack.length) roots++;
      i += m[0].length;
    } else if (ch === "&") {
      entityRe.lastIndex = i;
      const m = entityRe.exec(svg);
      assert.ok(m, `stray & at ${i}`);
      i += m[0].length;
    } else {
      if (!stack.length) assert.match(ch, /\s/, "text outside root");
      i++;
    }
  }
  assert.equal(stack.length, 0, `unclosed: ${stack.join(",")}`);
  assert.equal(roots, 1, "exactly one root element");
}
