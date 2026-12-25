export function slices(run, ms = 2.5) {
  let g = null;
  return () => {
    g ||= run();
    const until = performance.now() + ms;
    while (!g.next().done) if (performance.now() > until) return false;
    return true;
  };
}

export function runAll(steps) {
  for (const step of steps) while (step() === false);
}
