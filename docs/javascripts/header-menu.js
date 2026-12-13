/* Header fly-out menu: built from the site's own navigation, so it never
   drifts from zensical.toml. Sections with children become hover/focus/click
   dropdowns; top-level pages (e.g. Home) become plain links. */
(function () {
  function build() {
    var header = document.querySelector(".md-header__inner");
    var list = document.querySelector(".md-nav--primary > .md-nav__list");
    if (!header || !list || header.querySelector(".cat-menu")) return;

    var bar = document.createElement("nav");
    bar.className = "cat-menu";
    bar.setAttribute("aria-label", "Sections");
    var ul = document.createElement("ul");
    ul.className = "cat-menu__list";

    Array.prototype.forEach.call(list.children, function (li) {
      var item = document.createElement("li");
      item.className = "cat-menu__item";
      var sub = li.querySelector(":scope > nav .md-nav__list");

      if (sub) {
        var label = li.querySelector(":scope > label, :scope > a");
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cat-menu__trigger";
        btn.setAttribute("aria-expanded", "false");
        btn.setAttribute("aria-haspopup", "true");
        btn.textContent = label ? label.textContent.trim() : "Menu";

        var panel = document.createElement("ul");
        panel.className = "cat-menu__panel";
        Array.prototype.forEach.call(sub.querySelectorAll("a.md-nav__link"), function (a) {
          var row = document.createElement("li");
          var link = document.createElement("a");
          link.href = a.href;
          link.textContent = a.textContent.trim();
          if (a.classList.contains("md-nav__link--active")) {
            link.setAttribute("aria-current", "page");
          }
          row.appendChild(link);
          panel.appendChild(row);
        });

        btn.addEventListener("click", function () {
          var open = item.classList.toggle("is-open");
          btn.setAttribute("aria-expanded", String(open));
        });
        item.addEventListener("mouseenter", function () { btn.setAttribute("aria-expanded", "true"); });
        item.addEventListener("mouseleave", function () {
          item.classList.remove("is-open");
          btn.setAttribute("aria-expanded", "false");
        });
        item.addEventListener("focusout", function (e) {
          if (!item.contains(e.relatedTarget)) {
            item.classList.remove("is-open");
            btn.setAttribute("aria-expanded", "false");
          }
        });
        item.addEventListener("keydown", function (e) {
          if (e.key === "Escape") {
            item.classList.remove("is-open");
            btn.setAttribute("aria-expanded", "false");
            btn.focus();
          }
        });

        item.appendChild(btn);
        item.appendChild(panel);
      } else {
        var a = li.querySelector(":scope > a");
        if (!a) return;
        var link2 = document.createElement("a");
        link2.className = "cat-menu__trigger";
        link2.href = a.href;
        link2.textContent = a.textContent.trim();
        item.appendChild(link2);
      }
      ul.appendChild(item);
    });

    bar.appendChild(ul);
    var title = header.querySelector(".md-header__title");
    if (title && title.nextSibling) header.insertBefore(bar, title.nextSibling);
    else header.appendChild(bar);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
})();
