/* "Edit this page" hover hint: explains what the pencil is for and how to use
   it. The theme's own button only says "Edit this page", so we swap the native
   title for a styled tooltip (data-hint, drawn in extra.css) and keep an
   aria-label so screen readers get the same explanation. */
(function () {
  var HINT =
    "Spot a typo or an outdated step? This opens the page source on GitHub. " +
    "Sign in, make your change, and submit it as a pull request.";

  function init() {
    var link = document.querySelector('a.md-content__button[rel="edit"]');
    if (!link) return;
    link.removeAttribute("title");
    link.setAttribute("data-hint", HINT);
    link.setAttribute("aria-label", "Edit this page on GitHub. " + HINT);
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "edit noopener");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
