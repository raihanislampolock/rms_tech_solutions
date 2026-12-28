console.log("RMS Website Loaded");

document.addEventListener("DOMContentLoaded", () => {
    const slider = document.querySelector(".featured-swiper");

    if (!slider) {
        return;
    }

    const slideCount = slider.querySelectorAll(".swiper-slide").length;

    if (slideCount < 2) {
        return;
    }

    if (typeof Swiper === "undefined") {
        console.error("Featured products slider could not be initialized because Swiper is unavailable.");
        return;
    }

    const shouldLoop = slideCount >= 4;

    new Swiper(slider, {
        effect: "coverflow",
        centeredSlides: true,
        slidesPerView: 1.15,
        spaceBetween: 16,
        speed: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 800,
        loop: shouldLoop,
        rewind: !shouldLoop,
        autoplay: {
            delay: 5000,
            disableOnInteraction: false,
            pauseOnMouseEnter: true
        },
        coverflowEffect: {
            rotate: 0,
            stretch: 0,
            depth: 120,
            modifier: 1,
            slideShadows: false
        },
        navigation: {
            nextEl: ".featured-next",
            prevEl: ".featured-prev"
        },
        pagination: {
            el: ".featured-pagination",
            clickable: true
        },
        breakpoints: {
            576: {
                slidesPerView: Math.min(slideCount, 2.15),
                spaceBetween: 20
            },
            992: {
                slidesPerView: Math.min(slideCount, 3),
                spaceBetween: 24
            }
        }
    });
});


document.addEventListener("DOMContentLoaded", function () {
    var THEME_STORAGE_KEY = "rms_website_theme";
    var root = document.documentElement;
    var toggleBtn = document.getElementById("websiteThemeToggle");
    var iconEl = document.getElementById("websiteThemeIcon");
    var labelEl = document.getElementById("websiteThemeLabel");
    var metaTheme = document.querySelector('meta[name="theme-color"]');

    function getCurrentTheme() {
        var attr = root.getAttribute("data-theme");
        return attr === "light" ? "light" : "dark";
    }

    function syncThemeUI(theme) {
        var isLight = theme === "light";
        if (metaTheme) {
            metaTheme.setAttribute("content", isLight ? "#FFFFFF" : "#070B14");
        }
        if (toggleBtn) {
            toggleBtn.setAttribute("aria-pressed", isLight ? "true" : "false");
            toggleBtn.setAttribute("aria-label", isLight ? "Switch to dark theme" : "Switch to light theme");
            toggleBtn.setAttribute("title", isLight ? "Switch to Dark Mode" : "Switch to Light Mode");
        }
        if (iconEl) {
            iconEl.className = isLight ? "fa-solid fa-moon" : "fa-solid fa-sun";
        }
        if (labelEl) {
            labelEl.textContent = isLight ? "Dark" : "Light";
        }
    }

    function applyTheme(theme, animate) {
        if (animate) {
            root.classList.add("theme-transition");
            window.setTimeout(function () {
                root.classList.remove("theme-transition");
            }, 340);
        }
        root.setAttribute("data-theme", theme);
        try {
            localStorage.setItem(THEME_STORAGE_KEY, theme);
        } catch (e) {
            // Ignore storage restrictions
        }
        syncThemeUI(theme);
    }

    syncThemeUI(getCurrentTheme());

    if (toggleBtn) {
        toggleBtn.addEventListener("click", function () {
            var nextTheme = getCurrentTheme() === "light" ? "dark" : "light";
            applyTheme(nextTheme, true);
        });
    }
});
