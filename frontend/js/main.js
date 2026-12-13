// Splash intro screen: show the NEA splash briefly, then reveal the login form.

window.addEventListener("DOMContentLoaded", function () {
  var splash = document.getElementById("splashScreen");
  var login = document.getElementById("loginContainer");

  // No splash on this page: make sure the login form is visible.
  if (!splash) {
    if (login) login.style.display = "block";
    return;
  }

  setTimeout(function () {
    // Fade the splash out, then remove it and show the login form.
    splash.classList.add("hide");
    if (login) login.style.display = "block";

    setTimeout(function () {
      splash.style.display = "none";
    }, 600);
  }, 2200);
});
