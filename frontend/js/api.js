
(function (window) {
    "use strict";

    // Use the same hostname the frontend is served from so the CSRF and
    // session cookies are readable by this page and sent with requests.
    const API_HOST = window.location.hostname || "127.0.0.1";
    const API_PROTOCOL =
        window.location.protocol === "https:" ? "https:" : "http:";
    const API_BASE_URL = `${API_PROTOCOL}//${API_HOST}:8000/api`;

    function getCookie(name) {
        const prefix = name + "=";
        const cookie = document.cookie
            .split("; ")
            .find(row => row.startsWith(prefix));

        return cookie
            ? decodeURIComponent(cookie.substring(prefix.length))
            : null;
    }

    async function ensureCsrfCookie() {
        let token = getCookie("csrftoken");

        if (token) return token;

        const response = await fetch(`${API_BASE_URL}/csrf/`, {
            method: "GET",
            credentials: "include"
        });

        if (!response.ok) {
            throw new Error("Unable to initialize CSRF cookie.");
        }

        token = getCookie("csrftoken");

        if (!token) {
            throw new Error(
                "CSRF cookie was not received. Serve the frontend over HTTP " +
                "(for example with VS Code Live Server) rather than opening " +
                "the HTML file directly, and allow cookies for this site."
            );
        }

        return token;
    }

    function collectErrorMessages(value) {
        if (value === null || value === undefined) return [];
        if (typeof value === "string") return value ? [value] : [];
        if (typeof value === "number" || typeof value === "boolean") {
            return [String(value)];
        }
        if (Array.isArray(value)) {
            return value.flatMap(collectErrorMessages);
        }
        if (typeof value === "object") {
            return Object.values(value).flatMap(collectErrorMessages);
        }
        return [];
    }

    function buildErrorMessage(data) {
        if (!data) return "API request failed.";
        if (typeof data === "string") return data;

        if (typeof data.error === "string" && data.error) return data.error;
        if (Array.isArray(data.errors) && data.errors.length) {
            return collectErrorMessages(data.errors).join(" ");
        }
        if (typeof data.detail === "string" && data.detail) return data.detail;
        if (typeof data.message === "string" && data.message) return data.message;

        if (data.errors && typeof data.errors === "object") {
            const nested = collectErrorMessages(data.errors);
            if (nested.length) return nested.join(" ");
        }

        const messages = collectErrorMessages(data);
        return messages.length ? messages.join(" ") : "API request failed.";
    }

    async function request(endpoint, options = {}) {
        const method = (options.method || "GET").toUpperCase();
        const headers = { ...options.headers };

        const config = {
            ...options,
            method,
            headers,
            credentials: "include"
        };

        if (config.body && !(config.body instanceof FormData)) {
            headers["Content-Type"] = "application/json";
        }

        if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
            headers["X-CSRFToken"] = await ensureCsrfCookie();
        }

        const response = await fetch(
            `${API_BASE_URL}${endpoint}`,
            config
        );

        const text = await response.text();
        let data = null;

        if (text) {
            try {
                data = JSON.parse(text);
            } catch {
                data = { detail: text };
            }
        }

        if (!response.ok) {
            const error = new Error(buildErrorMessage(data));
            error.status = response.status;
            error.data = data;

            throw error;
        }

        return data;
    }

    function post(endpoint, body = {}) {
        return request(endpoint, {
            method: "POST",
            body: JSON.stringify(body)
        });
    }

    function put(endpoint, body = {}) {
        return request(endpoint, {
            method: "PUT",
            body: JSON.stringify(body)
        });
    }

    function patch(endpoint, body = {}) {
        return request(endpoint, {
            method: "PATCH",
            body: JSON.stringify(body)
        });
    }

    function deleteRequest(endpoint) {
        return request(endpoint, {
            method: "DELETE"
        });
    }

    function mapEmployee(employee) {
        if (!employee) return employee;
        return Object.assign({}, employee, {
            directorateId: employee.directorate
        });
    }

    function mapVisit(visit) {
        if (!visit) return visit;
        return Object.assign({}, visit, {
            employeeId: visit.employee,
            directorateId: visit.directorate,
            approved_departure_date: visit.visit_from,
            approved_arrival_date: visit.visit_to
        });
    }

    function mapDirectorate(directorate) {
        if (!directorate) return directorate;
        return Object.assign({}, directorate, {
            isActive:
                directorate.is_active !== undefined
                    ? Boolean(directorate.is_active)
                    : true,
            createdAt: directorate.created_at || null,
            employeeCount:
                directorate.employee_count !== undefined
                    ? directorate.employee_count
                    : directorate.total_employees,
            visitCount:
                directorate.visit_count !== undefined
                    ? directorate.visit_count
                    : directorate.total_visits
        });
    }

    function mapActivity(log) {
        if (!log) return log;
        return Object.assign({}, log, {
            user:
                log.username ||
                (log.user !== null && log.user !== undefined
                    ? "user #" + log.user
                    : "system"),
            role: log.role || "SYSTEM"
        });
    }

    window.NEAApi = {
        baseUrl: API_BASE_URL,
        getCookie,
        ensureCsrfCookie,
        request,
        get: endpoint => request(endpoint),
        post,
        put,
        patch,
        delete: deleteRequest,
        mapEmployee,
        mapVisit,
        mapDirectorate,
        mapActivity
    };

})(window);
