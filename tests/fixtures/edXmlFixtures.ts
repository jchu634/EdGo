/**
 * Golden anonymized Ed Discussion XML fixtures and a synthetic megathread
 * stress fixture for document pipeline regression tests.
 */

export interface GoldenXmlCase {
  readonly id: string;
  readonly description: string;
  readonly xml: string;
  readonly context?: {
    readonly courseId?: number;
    readonly maxThreadNumber?: number;
  };
}

export interface SyntheticThreadFixture {
  readonly id: string;
  readonly description: string;
  readonly threadXml: string;
  readonly commentXmls: readonly string[];
}

export const GOLDEN_ED_XML_CASES: readonly GoldenXmlCase[] = [
  {
    id: "inline-marks-links-entities",
    description:
      "Paragraph with bold, italic, underline, code, entity escapes, explicit link, email, and #thread ref",
    context: { courseId: 101, maxThreadNumber: 500 },
    xml:
      '<document version="2.0">' +
      '<paragraph>See #42 &amp; <bold>Assignment 3</bold> (<italic>updated</italic>, <underline>mandatory</underline>) — check <code>a &lt; b &amp;&amp; c &gt; 0</code>, <link href="https://example.edu/spec?x=1&amp;y=2">the spec</link>, or email staff@example.edu.</paragraph>' +
      "</document>",
  },
  {
    id: "headings-lists-blockquote",
    description:
      "Headings (level & number attrs), nested bullet/numbered lists, and blockquote",
    xml:
      '<document version="2.0">' +
      '<heading level="1">Week 5 Logistics</heading>' +
      '<heading number="2">Checklist</heading>' +
      '<list style="bullet">' +
      "<list-item><paragraph>Read <bold>Chapter 4</bold></paragraph></list-item>" +
      '<list-item><paragraph>Submit lab</paragraph><list style="number"><list-item><paragraph>Run tests</paragraph></list-item><list-item><paragraph>Push tag &quot;v1&quot;</paragraph></list-item></list></list-item>' +
      "</list>" +
      "<blockquote><paragraph>Late submissions incur a 10% penalty per day.</paragraph></blockquote>" +
      "</document>",
  },
  {
    id: "callouts-and-spoilers",
    description:
      "All 4 callout variants plus block spoiler containing heading, list, and math",
    xml:
      '<document version="2.0">' +
      '<callout type="info"><paragraph>Office hours moved to Room 204.</paragraph></callout>' +
      '<callout type="warning"><paragraph>Do not hardcode paths.</paragraph></callout>' +
      '<callout type="success"><paragraph>Autograder passed!</paragraph></callout>' +
      '<callout type="error"><paragraph>Memory leak detected.</paragraph></callout>' +
      "<spoiler>" +
      '<heading level="2">Solution Sketch</heading>' +
      "<paragraph>Use dynamic programming over <math>O(n \\log n)</math> states.</paragraph>" +
      '<list style="bullet"><list-item><paragraph>Base case: <math>dp[0] = 0</math></paragraph></list-item></list>' +
      "</spoiler>" +
      "</document>",
  },
  {
    id: "snippets-websnippet-media",
    description:
      "Runnable/line-numbered code snippet, plain pre, multi-file web-snippet, figure image, file, and video",
    xml:
      '<document version="2.0">' +
      '<snippet language="py" runnable="true" line-numbers="true"><snippet-file id="code">def fib(n):\n    return n if n &lt; 2 else fib(n - 1) + fib(n - 2)\nprint(fib(10))</snippet-file></snippet>' +
      "<pre>plain output &lt;ok&gt;</pre>" +
      '<web-snippet layout="compact" default-tab="preview">' +
      '<web-snippet-file language="html">&lt;button id="go"&gt;Click &amp; Run&lt;/button&gt;</web-snippet-file>' +
      '<web-snippet-file language="css">#go { color: #70069e; }</web-snippet-file>' +
      '<web-snippet-file language="js">document.getElementById("go").onclick = () =&gt; console.log("ok");</web-snippet-file>' +
      "</web-snippet>" +
      '<figure><image src="https://static.us.edusercontent.com/files/diagram.png" width="800" height="400"/></figure>' +
      '<file url="https://static.us.edusercontent.com/files/handout.pdf" filename="handout.pdf"/>' +
      '<video src="https://www.youtube.com/watch?v=dQw4w9WgXcQ" width="640" height="360"/>' +
      "</document>",
  },
  {
    id: "table-and-display-math",
    description: "GFM table with header/body rows and multiline display math",
    xml:
      '<document version="2.0">' +
      "<table>" +
      "<thead><tr><th>Algorithm</th><th>Time</th><th>Space</th></tr></thead>" +
      "<tbody>" +
      "<tr><td>Merge Sort</td><td><code>O(n log n)</code></td><td><code>O(n)</code></td></tr>" +
      "<tr><td>Quick Sort</td><td><code>O(n log n)</code></td><td><code>O(log n)</code></td></tr>" +
      "</tbody>" +
      "</table>" +
      "<math>\\begin{aligned}\nT(n) &amp;= 2T(n/2) + \\Theta(n) \\\\\n&amp;= \\Theta(n \\log n)\n\\end{aligned}</math>" +
      "</document>",
  },
];

function buildRichBlockSection(index: number): string {
  const calloutTypes = ["info", "warning", "success", "error"] as const;
  const calloutType = calloutTypes[index % calloutTypes.length];
  return (
    `<heading level="2">Section ${index}: Complexity &amp; Implementation</heading>` +
    `<paragraph>In step #${index + 1}, verify that <code>arr[i] &lt;= arr[j] &amp;&amp; arr[j] != &quot;sentinel&quot;</code> for <bold>all</bold> <italic>valid</italic> <underline>indices</underline>. See <link href="https://example.edu/notes/${index}?a=1&amp;b=2">lecture notes ${index}</link> or contact ta${index}@example.edu.</paragraph>` +
    `<callout type="${calloutType}"><paragraph>Callout ${index}: Watch out for off-by-one errors when <math>n = 2^{${index % 8}}</math> &apos;edge&apos; cases occur.</paragraph></callout>` +
    `<snippet language="py" runnable="true" line-numbers="true"><snippet-file id="code">def solve_${index}(xs):\n    # Check &lt;bound&gt; &amp; accumulate\n    total = 0\n    for x in xs:\n        if x &gt; 0:\n            total += x * ${index + 1}\n    return total\nprint(solve_${index}([1, 2, 3]))</snippet-file></snippet>` +
    `<spoiler><paragraph>Hidden hint ${index}: invariant holds for <math>\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}</math>.</paragraph><list style="bullet"><list-item><paragraph>Check base case <bold>${index}</bold></paragraph></list-item><list-item><paragraph>Inductive step with <code>k &lt; n</code></paragraph></list-item></list></spoiler>` +
    "<table><thead><tr><th>Case</th><th>Input</th><th>Expected</th></tr></thead><tbody>" +
    `<tr><td>Small ${index}</td><td><code>[1, 2]</code></td><td><code>${(index + 1) * 3}</code></td></tr>` +
    `<tr><td>Empty ${index}</td><td><code>[]</code></td><td><code>0</code></td></tr>` +
    "</tbody></table>"
  );
}

function buildWebSnippetSection(index: number): string {
  return (
    '<web-snippet layout="compact" default-tab="preview">' +
    `<web-snippet-file language="html">&lt;div class="card" data-id="${index}"&gt;&lt;h3&gt;Demo ${index} &amp; Preview&lt;/h3&gt;&lt;button id="btn-${index}"&gt;Run&lt;/button&gt;&lt;/div&gt;</web-snippet-file>` +
    `<web-snippet-file language="css">.card[data-id="${index}"] { padding: 12px; border: 1px solid #ccc; }</web-snippet-file>` +
    `<web-snippet-file language="js">const btn = document.getElementById("btn-${index}");\nif (btn) btn.addEventListener("click", () =&gt; console.log("clicked ${index}"));</web-snippet-file>` +
    "</web-snippet>"
  );
}

export function buildMegathreadFixture(): SyntheticThreadFixture {
  const threadSections: string[] = [
    '<heading level="1">Final Exam Megathread &amp; Reference Solutions</heading>',
    "<paragraph>Welcome to the course megathread! Review all sections carefully, including <math>\\forall x \\in \\mathbb{R},\\; x^2 \\ge 0</math>, entity escapes (&lt;tag&gt; &amp; &quot;quotes&quot; &apos;single&apos;), and embedded interactive sandboxes.</paragraph>",
  ];
  for (let i = 0; i < 12; i++) {
    threadSections.push(buildRichBlockSection(i));
    if (i % 3 === 0) {
      threadSections.push(buildWebSnippetSection(i));
    }
  }
  threadSections.push(
    '<figure><image src="https://static.us.edusercontent.com/files/overview.png" width="1200" height="600"/></figure>',
    '<file url="https://static.us.edusercontent.com/files/exam-cheatsheet.pdf" filename="exam-cheatsheet.pdf"/>',
    '<video src="https://www.youtube.com/watch?v=dQw4w9WgXcQ" width="640" height="360"/>',
  );
  const threadXml = `<document version="2.0">${threadSections.join("")}</document>`;

  const commentXmls: string[] = [];
  for (let i = 0; i < 80; i++) {
    const parts = [
      buildRichBlockSection(100 + i),
      i % 8 === 0 ? buildWebSnippetSection(100 + i) : "",
    ];
    commentXmls.push(`<document version="2.0">${parts.join("")}</document>`);
  }

  return {
    id: "megathread-180kb",
    description:
      "Synthetic megathread with snippets, web-snippets, tables, callouts, spoilers, math, and entity escapes",
    threadXml,
    commentXmls,
  };
}
