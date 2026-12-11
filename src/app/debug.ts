// Debug mode, for curating: `?debug` (or `#debug`) turns it on and it stays on in this browser;
// `?debug=0` turns it off. Read once at startup.

const KEY = 'gt:debug';

function read(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('debug');
    if (q !== null) {
      if (q === '0' || q === 'false') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, '1');
    }
    if (location.hash === '#debug') {
      localStorage.setItem(KEY, '1');
      history.replaceState(null, '', location.pathname + location.search);
    }
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export const DEBUG = read();
