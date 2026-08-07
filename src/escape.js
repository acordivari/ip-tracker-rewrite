// Shared by the IP card and the crawler panel: both render values that came off
// the network into innerHTML.
export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
