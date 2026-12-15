$(document).ready(function () {

    $("#loginForm").submit(function (e) {

        e.preventDefault();

        $.ajax({

            url: "/website/login",

            type: "POST",

            data: $(this).serialize(),

            success: function (response) {

                if (response.status) {

                    alert(response.message);

                    window.location.href = "/website/account";

                } else {

                    alert(response.message);

                }

            },

            error: function () {

                alert("Login failed.");

            }

        });

    });

});