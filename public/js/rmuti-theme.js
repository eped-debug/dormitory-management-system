/* ==============================================
   DormRMUTI - Global Light / Dark Theme
   ใช้ร่วมกันทุกหน้าในโปรเจกต์

   - บันทึกธีมด้วย LocalStorage
   - แสดงปุ่มเปลี่ยนธีมเฉพาะหน้าหลัก
   - ไม่สร้างปุ่มซ้ำใน iframe
   - รองรับการเปลี่ยนธีมข้ามหน้า
============================================== */

(function () {
  "use strict";

  // ==========================================
  // 1. SETTINGS
  // ==========================================

  const THEME_KEY = "dormrmti_theme";

  // ==========================================
  // 2. READ SAVED THEME
  // ==========================================

  function getStoredTheme() {
    try {
      const savedTheme = localStorage.getItem(THEME_KEY);

      return savedTheme === "light" ? "light" : "dark";
    } catch (error) {
      return "dark";
    }
  }

  // ==========================================
  // 3. APPLY THEME
  // ==========================================

  function applyTheme(theme, save = false) {
    const currentTheme = theme === "light" ? "light" : "dark";

    document.documentElement.setAttribute("data-theme", currentTheme);

    // บันทึกธีมลง LocalStorage
    if (save) {
      try {
        localStorage.setItem(THEME_KEY, currentTheme);
      } catch (error) {
        console.warn("ไม่สามารถบันทึกธีมได้:", error);
      }
    }

    // อัปเดตข้อความและไอคอนบนปุ่ม
    updateThemeButton(currentTheme);

    // แจ้งระบบอื่น ๆ เช่น Chart.js ว่าธีมเปลี่ยน
    window.dispatchEvent(
      new CustomEvent("dormrmti:themechange", {
        detail: {
          theme: currentTheme,
        },
      }),
    );

    // ส่งธีมไปยัง iframe ภายในหน้า
    syncIframeThemes(currentTheme);
  }

  // ==========================================
  // 4. UPDATE THEME BUTTON
  // ==========================================

  function updateThemeButton(theme) {
    const button = document.getElementById("dorm-theme-switch");

    if (!button) {
      return;
    }

    const isDark = theme === "dark";

    button.setAttribute(
      "aria-label",
      isDark ? "เปลี่ยนเป็นโหมดสว่าง" : "เปลี่ยนเป็นโหมดมืด",
    );

    button.setAttribute(
      "title",
      isDark ? "เปลี่ยนเป็นโหมดสว่าง" : "เปลี่ยนเป็นโหมดมืด",
    );

    if (isDark) {
      button.innerHTML = `
                <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                >
                    <circle
                        cx="12"
                        cy="12"
                        r="4"
                    />
                    <path
                        d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M6.35 17.65l-1.42 1.42M19.07 4.93l-1.42 1.42"
                    />
                </svg>

                <span>โหมดสว่าง</span>
            `;
    } else {
      button.innerHTML = `
                <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                >
                    <path
                        d="M20.985 12.486A9 9 0 0 1 11.514 3.015 9 9 0 1 0 20.985 12.486Z"
                    />
                </svg>

                <span>โหมดมืด</span>
            `;
    }
  }

  // ==========================================
  // 5. SYNC IFRAME THEMES
  // ==========================================

  function syncIframeThemes(theme) {
    const frames = document.querySelectorAll("iframe");

    frames.forEach(function (frame) {
      try {
        const frameWindow = frame.contentWindow;

        if (frameWindow && frameWindow.DormTheme) {
          // เปลี่ยนธีมใน iframe โดยไม่ต้อง
          // สร้างปุ่มเปลี่ยนธีมอีกอัน
          frameWindow.DormTheme.apply(theme);
        }
      } catch (error) {
        // iframe ต่างโดเมนอาจไม่อนุญาต
        // ให้เข้าถึงข้อมูลภายใน
        console.warn("ไม่สามารถซิงก์ธีม iframe:", error);
      }
    });
  }

  // ==========================================
  // 6. THEME API
  // ==========================================

  window.DormTheme = {
    get: function () {
      return (
        document.documentElement.getAttribute("data-theme") || getStoredTheme()
      );
    },

    apply: function (theme) {
      applyTheme(theme, false);
    },

    set: function (theme) {
      applyTheme(theme, true);
    },

    toggle: function () {
      const currentTheme = this.get();

      const nextTheme = currentTheme === "light" ? "dark" : "light";

      applyTheme(nextTheme, true);
    },
  };

  // ==========================================
  // 7. APPLY INITIAL THEME
  // ==========================================

  applyTheme(getStoredTheme(), false);

  // ==========================================
  // 8. CHECK IF PAGE IS INSIDE IFRAME
  // ==========================================

  function isInsideIframe() {
    try {
      return window.self !== window.top;
    } catch (error) {
      return true;
    }
  }

  // ==========================================
  // 9. CREATE THEME BUTTON
  // ==========================================

  function createThemeButton() {
    // สำคัญ:
    // หากหน้าเว็บอยู่ภายใน iframe
    // ไม่ต้องสร้างปุ่มเปลี่ยนธีม
    if (isInsideIframe()) {
      return;
    }

    // ป้องกันการสร้างปุ่มซ้ำ
    if (document.getElementById("dorm-theme-switch")) {
      return;
    }

    const button = document.createElement("button");

    button.type = "button";

    button.id = "dorm-theme-switch";

    button.className = "dorm-theme-switch";

    button.addEventListener("click", function () {
      window.DormTheme.toggle();
    });

    document.body.appendChild(button);

    updateThemeButton(window.DormTheme.get());
  }

  // ==========================================
  // 10. INITIALIZE
  // ==========================================

  function initializeTheme() {
    createThemeButton();

    // ซิงก์ธีมเมื่อ iframe โหลดหน้าเสร็จ
    const frames = document.querySelectorAll("iframe");

    frames.forEach(function (frame) {
      frame.addEventListener("load", function () {
        syncIframeThemes(window.DormTheme.get());
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeTheme);
  } else {
    initializeTheme();
  }

  // ==========================================
  // 11. LOCALSTORAGE SYNC
  // ==========================================

  window.addEventListener("storage", function (event) {
    if (event.key === THEME_KEY) {
      applyTheme(getStoredTheme(), false);
    }
  });
})();

(function () {
  function refresh() {
    const theme = DormTheme.get(),
      button = document.getElementById("themeToggle");
    if (button) {
      button.innerHTML =
        '<span class="material-symbols-outlined" aria-hidden="true">' +
        (theme === "dark" ? "light_mode" : "dark_mode") +
        "</span><span>" +
        (theme === "dark" ? "โหมดสว่าง" : "โหมดมืด") +
        "</span>";
      button.setAttribute(
        "aria-label",
        theme === "dark" ? "เปลี่ยนเป็นโหมดสว่าง" : "เปลี่ยนเป็นโหมดมืด",
      );
      button.setAttribute("aria-pressed", String(theme === "light"));
    }
    if (typeof App === "undefined" || !App.charts) return;
    const css = getComputedStyle(document.documentElement);
    for (const chart of Object.values(App.charts)) {
      if (!chart || !chart.options) continue;
      chart.options.color = css.getPropertyValue("--theme-muted").trim();
      for (const scale of Object.values(chart.options.scales || {})) {
        scale.ticks = {
          ...scale.ticks,
          color: css.getPropertyValue("--theme-muted").trim(),
        };
        scale.grid = {
          ...scale.grid,
          color: css.getPropertyValue("--theme-chart-grid").trim(),
        };
      }
      if (chart.config.type === "doughnut")
        for (const ds of chart.data.datasets)
          ds.borderColor = css.getPropertyValue("--theme-card").trim();
      chart.update("none");
    }
  }
  window.addEventListener("dormrmti:themechange", refresh);
  document.addEventListener("DOMContentLoaded", function () {
    const menu = document.getElementById("menuToggle"),
      links = document.getElementById("navLinks");
    function close() {
      links.classList.remove("active");
      menu.setAttribute("aria-expanded", "false");
      menu.setAttribute("aria-label", "เปิดเมนู");
    }
    menu?.addEventListener("click", function () {
      const open = links.classList.toggle("active");
      menu.setAttribute("aria-expanded", String(open));
      menu.setAttribute("aria-label", open ? "ปิดเมนู" : "เปิดเมนู");
    });
    links
      ?.querySelectorAll("a")
      .forEach((link) => link.addEventListener("click", close));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && links && menu) close();
    });
    if (typeof App !== "undefined")
      for (const name of [
        "renderPaymentWheel",
        "renderRepairsChart",
        "renderUtilityChart",
      ]) {
        const render = App[name];
        App[name] = function (...args) {
          const result = render.apply(this, args);
          refresh();
          return result;
        };
      }
    refresh();
  });
})();
