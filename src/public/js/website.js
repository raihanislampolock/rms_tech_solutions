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