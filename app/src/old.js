// Runs before the app, in the oldest language there is: a browser that cannot read the app would show an empty page. The build puts the words in.
(function () {
  var words = '__WORDS__';
  var stores = '__STORES__';
  function add(to, tag, text, name) {
    var e = document.createElement(tag);
    e.appendChild(document.createTextNode(text));
    if (name) e.className = name;
    to.appendChild(e);
    return e;
  }
  function say() {
    var w = words[(navigator.language || '').slice(0, 2).toLowerCase()] || words.en;
    var inside = /; wv\)/.test(navigator.userAgent);
    var box = document.getElementById('app');
    if (!box || box.firstChild) return;
    box.className = 'too-old';
    add(box, 'h1', w.title);
    add(box, 'p', inside ? w.phone : w.browser);
    if (inside) for (var k = 0; k < stores.length; k++) add(box, 'a', stores[k].name, 'btn wide').href = stores[k].url;
  }
  // The app is large: on a slow phone nothing would be painted until it has been read. So the page is drawn first, with its sign of waiting.
  var app = document.currentScript.getAttribute('data-app');
  var started = false;
  function start() {
    if (started) return;
    started = true;
    var s = document.createElement('script');
    s.src = app;
    document.head.appendChild(s);
  }
  addEventListener('DOMContentLoaded', function () {
    requestAnimationFrame(function () {
      requestAnimationFrame(start);
    });
    setTimeout(start, 300); // out of sight nothing is drawn
  });
  addEventListener('error', function (e) {
    if (/SyntaxError/.test(e.message || '')) say();
  });
})();
