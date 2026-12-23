# 🧪 E2E Testing Guide — NEA Foreign Visit Portal

Two test frameworks are set up: **Selenium** (Django-integrated) and **Cypress** (modern frontend E2E). Pick the one that fits your workflow.

---

## 1. Selenium (Recommended for Django stack)

Best if you want to test both Django Admin **and** the frontend in one framework, using Django's test database.

### Install dependencies
```bash
cd /home/samiee/NEA_Project/backend
pip install -r requirements-test.txt
```

### What you need locally
- **Google Chrome** (or Firefox) installed on your machine
- `webdriver-manager` will auto-download ChromeDriver for you

### Create a test superuser
```bash
cd /home/samiee/NEA_Project/backend
python3 manage.py createsuperuser --username selenium_admin --email admin@example.com
```
(Set password to `SeleniumPass123!` or update the test file.)

### Run the Selenium tests
```bash
cd /home/samiee/NEA_Project/backend
python3 manage.py test apps.foreign_visits.tests_selenium
```

### What the Selenium tests cover
| Test | What it checks |
|------|----------------|
| `AgencyAdminSeleniumTest.test_admin_agency_list_shows_website_column` | Django Admin agencies list shows the **Website** column |
| `AgencyAdminSeleniumTest.test_admin_create_agency_with_website` | Can create an agency via Admin with a website URL |
| `FrontendVisitSeleniumTest.test_add_visit_with_past_dates` | Can enter approved dates in the past (e.g. Dec 15 when today is Dec 26) |
| `FrontendVisitSeleniumTest.test_future_actual_date_is_rejected` | Future actual dates are blocked with a validation error |
| `InsightsSeleniumTest.test_insights_graphs_render` | Insights page renders SVG graphs |

---

## 2. Cypress (Modern frontend E2E)

Best if you prefer a dedicated frontend test runner with time-travel debugging.

### Install dependencies
```bash
cd /home/samiee/NEA_Project/frontend
npm install
```

### Create a test superuser
```bash
cd /home/samiee/NEA_Project/backend
python3 manage.py createsuperuser --username selenium_admin --email admin@example.com
```

### Start the Django dev server
```bash
cd /home/samiee/NEA_Project/backend
python3 manage.py runserver
```

### Run Cypress
```bash
# Open the interactive test runner:
cd /home/samiee/NEA_Project/frontend
npx cypress open

# Or run headless (CI):
npx cypress run
```

### What the Cypress tests cover
| Test | What it checks |
|------|----------------|
| Loads foreign visits page | Add form is visible |
| Submit visit with past dates | Past approved dates accepted |
| Reject future actual date | Validation error shown for future dates |
| Insights page renders graphs | SVG charts appear |

---

## 3. Quick comparison

| | Selenium | Cypress |
|------|----------|---------|
| **Django integration** | ✅ Native (`LiveServerTestCase`) | ❌ Separate process |
| **Tests Django Admin** | ✅ Yes | ⚠️ Possible but more setup |
| **Tests frontend** | ✅ Yes | ✅ Yes |
| **Browser driver** | Auto-managed by `webdriver-manager` | Bundled with Cypress |
| **Node.js needed** | ❌ No | ✅ Yes |
| **Best for** | Full-stack Django + frontend | Frontend-focused E2E |

---

## 4. Troubleshooting

**Selenium: `SessionNotCreatedException`**
- Make sure Chrome is installed and its version matches ChromeDriver. `webdriver-manager` usually handles this.

**Selenium: Tests fail on login**
- Make sure you created the `selenium_admin` superuser with password `SeleniumPass123!`.

**Cypress: `ECONNREFUSED localhost:8000`**
- Start the Django dev server first: `python3 manage.py runserver`

**Cypress: Login cookie not set**
- Make sure the superuser exists and the login API (`/api/employees/auth/login/`) is reachable.

---

## 5. Adding new tests

- **Selenium**: Add test methods to `backend/apps/foreign_visits/tests_selenium.py`
- **Cypress**: Add new `.cy.js` files to `frontend/cypress/e2e/`
