/** Print only `el` (see the print rules in styles.css). */
export function printElement(el: HTMLElement | null) {
  if (!el) return window.print();
  const cleanup = () => {
    document.body.classList.remove("print-target-mode");
    el.classList.remove("print-target");
    window.removeEventListener("afterprint", cleanup);
  };
  document.body.classList.add("print-target-mode");
  el.classList.add("print-target");
  window.addEventListener("afterprint", cleanup);
  window.print();
  // Some browsers don't fire afterprint reliably; print() is blocking in most, so clean up shortly after.
  setTimeout(cleanup, 1000);
}
