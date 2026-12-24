// Runs in the page (8.3.0): every piece of text in a points-history chart must
// sit outside the plot, clear of the other labels and inside the chart's box.
// Returns the offenders; an empty list is a pass.
module.exports = function chartTextProblems() {
  const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const problems = [];
  for (const wrap of document.querySelectorAll('.history-chart-wrap')) {
    const box = wrap.getBoundingClientRect(), plot = wrap.querySelector('.history-chart').getBoundingClientRect();
    const texts = [], walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const range = document.createRange(); range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1) texts.push({ text: node.textContent.trim().slice(0, 40), r });
    }
    texts.forEach((a, i) => {
      if (hit(a.r, plot)) problems.push('over the plot: ' + a.text);
      if (a.r.left < box.left - 1 || a.r.right > box.right + 1 || a.r.top < box.top - 3 || a.r.bottom > box.bottom + 3) problems.push('outside the chart: ' + a.text);
      for (const b of texts.slice(i + 1)) if (hit(a.r, b.r)) problems.push('text on text: ' + a.text + ' | ' + b.text);
    });
  }
  return problems;
};
