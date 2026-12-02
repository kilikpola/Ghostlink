/**
 * DOMPurify-backed replacement for sanitizeHTML (RC follow-up, audit item 4).
 *
 * WHY: src/markdown/sanitize.js hand-rolls a sanitizer that parses as text/html
 * but re-serializes with XMLSerializer, and the result is re-parsed as HTML via
 * dangerouslySetInnerHTML (index.html). An HTML-parse -> XML-serialize ->
 * HTML-reparse round-trip is the classic breeding ground for mutation XSS.
 * DOMPurify is the vetted, widely-reviewed sanitizer; this module configures it
 * to EXACTLY the policy sanitize.js already enforces, and drops the round-trip.
 *
 * SCOPE: this module only overrides `sanitizeHTML` (and HTMLSanitizer#sanitize).
 * It deliberately reuses sanitize.js for everything else (escapeHTML,
 * unescapeHTML, stripAllHTML, validateAttribute, …), so load it AFTER both the
 * vendored DOMPurify and the existing sanitize.js:
 *
 *   <script src="vendor/dompurify.min.js"></script>   (pinned; see below)
 *   <script src="src/markdown/sanitize.js"></script>
 *   <script src="src/markdown/sanitize-dompurify.js"></script>
 *
 * VENDORING (no CDN at runtime): download a pinned release, record its version
 * and SHA-256, and commit it under vendor/:
 *   curl -fsSLo vendor/dompurify.min.js \
 *     https://unpkg.com/dompurify@<VERSION>/dist/purify.min.js
 *   sha256sum vendor/dompurify.min.js   # record in vendor/README / lockfile
 * (fetch once at build/vendor time, exactly like build-vendor.js does for the
 * other deps — the running app loads only the committed vendor/ copy.)
 */
(function (global) {
  'use strict';

  var DOMPurify = global.DOMPurify;
  if (!DOMPurify || typeof DOMPurify.sanitize !== 'function') {
    // Fail loud rather than silently leaving the hand-rolled path in place:
    // a missing vendored lib is a build error, not a runtime fallback.
    console.error('[sanitize-dompurify] DOMPurify not found — vendor it before loading this module.');
    return;
  }

  // The exact policy from sanitize.js.
  var ALLOWED_TAGS = ['strong', 'em', 'code', 'pre', 'del', 'blockquote', 'br', 'a'];
  var ALLOWED_ATTR = ['href', 'target', 'rel'];

  // Fail-closed URL allowlist — identical semantics to sanitize.js isSafeURL:
  // only http(s)/mailto/tel, in-page (#, empty), and same-origin relative
  // (/, ./, ../) pass; protocol-relative (//) and everything else are rejected.
  function isSafeURL(url) {
    if (typeof url !== 'string') return false;
    var u = url.trim().toLowerCase();
    if (u === '' || u === '#' || u === '/' ||
        u.indexOf('http://') === 0 || u.indexOf('https://') === 0 ||
        u.indexOf('mailto:') === 0 || u.indexOf('tel:') === 0) return true;
    if (u.indexOf('//') === 0) return false;              // protocol-relative
    if (u.indexOf('/') === 0) return true;                // root-relative
    if (u.indexOf('./') === 0 || u.indexOf('../') === 0) return true; // relative
    return false;                                          // default deny
  }

  // Re-check href against the fail-closed allowlist (defence in depth over
  // DOMPurify's own URI filter), and harden anchors the way sanitize.js does.
  DOMPurify.addHook('afterSanitizeAttributes', function (node) {
    if (node.nodeName && node.nodeName.toLowerCase() === 'a') {
      var href = node.getAttribute('href');
      if (href && !isSafeURL(href)) node.removeAttribute('href');
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });

  var CONFIG = {
    ALLOWED_TAGS: ALLOWED_TAGS,
    ALLOWED_ATTR: ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    FORBID_CONTENTS: [],        // we unwrap (keep text of) disallowed tags, as sanitize.js did
    KEEP_CONTENT: true,
    RETURN_DOM: false,
    RETURN_DOM_FRAGMENT: false,
    USE_PROFILES: { html: true }
  };

  function sanitizeHTML(html) {
    if (typeof html !== 'string' || html === '') return '';
    return DOMPurify.sanitize(html, CONFIG);
  }

  // Override the exports sanitize.js installed, keeping everything else it set.
  global.sanitizeHTML = sanitizeHTML;
  if (global.HTMLSanitizer && global.HTMLSanitizer.prototype) {
    global.HTMLSanitizer.prototype.sanitize = function (html) { return sanitizeHTML(html); };
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports.sanitizeHTML = sanitizeHTML;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
