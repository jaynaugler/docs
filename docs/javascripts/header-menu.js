/* Header fly-out menu: a single "Guides" dropdown built from the site's own
   navigation, so it never drifts from zensical.toml. Each nested nav section
   becomes a headed group of links inside the panel. */
(function () {
  function build() {
    var header = document.querySelector(".md-header__inner");
    var list = document.querySelector(".md-nav--primary > .md-nav__list");
    if (!header || !list || header.querySelector(".cat-menu")) return;

    var bar = document.createElement("nav");
    bar.className = "cat-menu";
    bar.setAttribute("aria-label", "Guides");
    var item = document.createElement("div");
    item.className = "cat-menu__item";

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cat-menu__trigger";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-haspopup", "true");
    btn.textContent = "Guides";

    var panel = document.createElement("div");
    panel.className = "cat-menu__panel";

    // One group per nested section in the nav; top-level pages (Home) are skipped.
    Array.prototype.forEach.call(list.children, function (li) {
      var sub = li.querySelector(":scope > nav .md-nav__list");
      var label = li.querySelector(":scope > label");
      if (!sub || !label) return;

      var group = document.createElement("div");
      group.className = "cat-menu__group";
      var heading = document.createElement("p");
      heading.className = "cat-menu__heading";
      heading.textContent = label.textContent.trim();
      var links = document.createElement("ul");
      links.className = "cat-menu__links";

      Array.prototype.forEach.call(sub.querySelectorAll("a.md-nav__link"), function (a) {
        var row = document.createElement("li");
        var link = document.createElement("a");
        link.href = a.href;
        link.textContent = a.textContent.trim();
        if (a.classList.contains("md-nav__link--active")) {
          link.setAttribute("aria-current", "page");
        }
        row.appendChild(link);
        links.appendChild(row);
      });

      group.appendChild(heading);
      group.appendChild(links);
      panel.appendChild(group);
    });
    if (!panel.children.length) return;

    function close() {
      item.classList.remove("is-open");
      btn.setAttribute("aria-expanded", "false");
    }
    btn.addEventListener("click", function () {
      var open = item.classList.toggle("is-open");
      btn.setAttribute("aria-expanded", String(open));
    });
    item.addEventListener("mouseenter", function () { btn.setAttribute("aria-expanded", "true"); });
    item.addEventListener("mouseleave", close);
    item.addEventListener("focusout", function (e) {
      if (!item.contains(e.relatedTarget)) close();
    });
    item.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { close(); btn.focus(); }
    });

    item.appendChild(btn);
    item.appendChild(panel);
    bar.appendChild(item);
    var title = header.querySelector(".md-header__title");
    if (title && title.nextSibling) header.insertBefore(bar, title.nextSibling);
    else header.appendChild(bar);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
})();
