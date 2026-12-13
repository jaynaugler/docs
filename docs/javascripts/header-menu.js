/* Header fly-out menu: a cascading "Guides" menu built from the site's own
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
      var sub = li.querySelector(":scope > nav:not(.md-nav--secondary) > .md-nav__list");
      var label = li.querySelector(":scope > label");
      if (!sub || !label) return;

      var group = document.createElement("div");
      group.className = "cat-menu__group";
      var heading = document.createElement("button");
      heading.type = "button";
      heading.className = "cat-menu__heading";
      heading.setAttribute("aria-haspopup", "true");
      heading.setAttribute("aria-expanded", "false");
      heading.textContent = label.textContent.trim();
      var links = document.createElement("ul");
      links.className = "cat-menu__sub";

      Array.prototype.forEach.call(sub.querySelectorAll("a.md-nav__link"), function (a) {
        if (a.closest(".md-nav--secondary")) return; // skip "On this page" entries
        var row = document.createElement("li");
        var link = document.createElement("a");
        link.href = a.href;
        link.textContent = a.textContent.trim();
        if (a.classList.contains("md-nav__link--active")) {
          link.setAttribute("aria-current", "page");
          group.classList.add("has-current");
        }
        row.appendChild(link);
        links.appendChild(row);
      });

      function closeGroup() {
        group.classList.remove("is-open");
        heading.setAttribute("aria-expanded", "false");
      }
      function openGroup() {
        Array.prototype.forEach.call(panel.querySelectorAll(".cat-menu__group.is-open"), function (g) {
          if (g !== group) g.classList.remove("is-open");
        });
        group.classList.add("is-open");
        heading.setAttribute("aria-expanded", "true");
      }
      heading.addEventListener("click", function () {
        if (group.classList.contains("is-open")) closeGroup(); else openGroup();
      });
      group.addEventListener("mouseenter", openGroup);
      group.addEventListener("mouseleave", closeGroup);

      group.appendChild(heading);
      group.appendChild(links);
      panel.appendChild(group);
    });
    if (!panel.children.length) return;

    function close() {
      item.classList.remove("is-open");
      Array.prototype.forEach.call(panel.querySelectorAll(".is-open"), function (g) {
        g.classList.remove("is-open");
      });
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

    // Plain "Home" link beside the menu, taken from the first top-level nav page.
    var homeSrc = list.querySelector(":scope > .md-nav__item > a.md-nav__link");
    if (homeSrc) {
      var home = document.createElement("a");
      home.className = "cat-menu__trigger";
      home.href = homeSrc.href;
      home.textContent = "Home";
      bar.appendChild(home);
    }
    bar.appendChild(item);
    var title = header.querySelector(".md-header__title");
    if (title && title.nextSibling) header.insertBefore(bar, title.nextSibling);
    else header.appendChild(bar);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
})();
