const API_BASE_URL = "http://127.0.0.1:8000/api";

async function getCsrfToken() {
    let cookie = document.cookie
        .split("; ")
        .find(row => row.startsWith("csrftoken="));

    if (!cookie) {
        await fetch(
            "http://127.0.0.1:8000/api/employees/auth/csrf/",
            {
                method: "GET",
                credentials: "include"
            }
        );

        cookie = document.cookie
            .split("; ")
            .find(row => row.startsWith("csrftoken="));
    }

    return cookie ? cookie.split("=")[1] : null;
}

async function apiRequest(endpoint, options = {}) {
    const method = (options.method || "GET").toUpperCase();

    const headers = {
        "Content-Type": "application/json",
        ...options.headers
    };

    const config = {
        ...options,
        method,
        headers,
        credentials: "include"
    };

    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
        const csrfToken = await getCsrfToken();

        if (!csrfToken) {
            throw new Error("Unable to obtain CSRF token.");
        }

        headers["X-CSRFToken"] = csrfToken;
    }

    const response = await fetch(
        `${API_BASE_URL}${endpoint}`,
        config
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            data.error || data.detail || "API request failed."
        );
    }

    return data;
}