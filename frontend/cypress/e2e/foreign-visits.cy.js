/// <reference types="cypress" />

describe("NEA Foreign Visit Portal — Frontend E2E", () => {
  const adminUsername = "selenium_admin";
  const adminPassword = "SeleniumPass123!";

  beforeEach(() => {
    // Log in via the Django API and capture the session cookie.
    // NOTE: Create the superuser first via Django:
    //   python3 manage.py createsuperuser --username selenium_admin --email admin@example.com
    cy.request({
      method: "POST",
      url: "/api/employees/auth/login/",
      body: { username: adminUsername, password: adminPassword },
      failOnStatusCode: false,
    }).then((resp) => {
      const setCookie = resp.headers["set-cookie"];
      if (setCookie) {
        const match = String(setCookie).match(/sessionid=([^;]+)/);
        if (match) {
          cy.setCookie("sessionid", match[1]);
        }
      }
    });
  });

  it("loads the foreign visits page and shows the add form", () => {
    cy.visit("/foreign-visits.html");
    cy.get("#addVisitForm", { timeout: 10000 }).should("be.visible");
  });

  it("submits a visit with past dates (e.g. Dec 15 when today is Dec 26)", () => {
    cy.visit("/foreign-visits.html");

    // Employee combo.
    cy.get("#visitEmployee").click().type("NEA-9001");
    cy.get("#visitEmployeeCombo .combo-item").first().click();

    // Directorate.
    cy.get("#visitSendingOffice").select("Test Directorate");

    // Sending arrangement.
    cy.get("#visitSendingArrangement").select("OWN_OFFICE");

    // Country.
    cy.get("#visitCountry").type("Japan");

    // Purpose.
    cy.get("#visitPurpose").type("Official meeting");

    // Approved dates — past dates are allowed.
    cy.get("#visitFrom").type("2026-12-15");
    cy.get("#visitTo").type("2026-12-18");

    // TA / DA providers.
    cy.get("#visitTa").type("NEA");
    cy.get("#visitTaCombo .combo-item").first().click();

    cy.get("#visitDa").type("NEA");
    cy.get("#visitDaCombo .combo-item").first().click();

    cy.get("button[type='submit']").click();

    // Expect a success or result message.
    cy.get("#addVisitMsg", { timeout: 10000 }).should("be.visible");
  });

  it("rejects a future actual departure date", () => {
    cy.visit("/foreign-visits.html");

    cy.get("#visitFrom").type("2026-12-15");
    cy.get("#visitTo").type("2026-12-18");

    // Future actual date.
    cy.get("#visitActualFrom").type("2030-01-01");

    cy.get("button[type='submit']").click();

    // Expect a validation error.
    cy.get("#addVisitMsg.error", { timeout: 10000 }).should(
      "contain.text",
      "future"
    );
  });

  it("insights page renders graphs", () => {
    cy.visit("/insights.html");
    cy.get("#repFiscalMonthChart", { timeout: 15000 }).should(
      "contain",
      "svg"
    );
  });
});
