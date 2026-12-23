"""
Selenium E2E tests for the NEA Foreign Visit Portal.

These tests use Django's LiveServerTestCase so they run against a real
browser hitting the live Django development server. They cover:

1. Django Admin — agencies list shows the Website field, can create an
   agency with a website URL.
2. Frontend — add a foreign visit with past dates (e.g. Dec 15 when
   today is Dec 26), and validation rejects future actual dates.
3. Frontend — Insights & Reporting page renders its graphs.

Prerequisites (install locally):
    pip install -r requirements-test.txt
    # Also install a browser (Chrome or Firefox) and its driver, or let
    # webdriver-manager download ChromeDriver for you.

Run:
    cd backend
    python3 manage.py test apps.foreign_visits.tests_selenium
"""

from django.contrib.auth import get_user_model
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.test import Client

from selenium import webdriver
from selenium.webdriver.chrome.service import Service as ChromeService
from selenium.webdriver.chrome.options import Options as ChromeOptions
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from webdriver_manager.chrome import ChromeDriverManager

from apps.employees.models import Directorate, Employee
from apps.foreign_visits.models import Agency


User = get_user_model()


class BaseSeleniumTest(StaticLiveServerTestCase):
    """Base class: starts a headless Chrome browser and logs in via Django session."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        options = ChromeOptions()
        # Headless is required in CI / containers without a display.
        # Remove "--headless=new" if you want to watch the browser.
        options.add_argument("--headless=new")
        options.add_argument("--no-sandbox")
        options.add_argument("--disable-dev-shm-usage")
        options.add_argument("--disable-gpu")
        options.add_argument("--window-size=1920,1080")

        service = ChromeService(ChromeDriverManager().install())
        cls.selenium = webdriver.Chrome(service=service, options=options)
        cls.selenium.implicitly_wait(10)
        cls.wait = WebDriverWait(cls.selenium, 10)

    @classmethod
    def tearDownClass(cls):
        cls.selenium.quit()
        super().tearDownClass()

    def setUp(self):
        # Create an admin superuser for the tests.
        self.admin_user = User.objects.create_superuser(
            username="selenium_admin",
            email="admin@example.com",
            password="SeleniumPass123!",
        )
        self.directorate = Directorate.objects.create(
            name="Test Directorate", code="TEST", is_active=True
        )
        self.employee = Employee.objects.create(
            employee_id="NEA-9001",
            directorate=self.directorate,
            pan_number="111222333",
            full_name="Selenium Tester",
            designation="Engineer",
            working_office="Test Office",
        )

        # Log in via Django test client so we can grab the session cookie.
        client = Client()
        client.login(username="selenium_admin", password="SeleniumPass123!")
        session_key = client.session.session_key

        # Inject the session cookie into the browser so protected pages work.
        self.selenium.get(self.live_server_url + "/admin/")
        self.selenium.add_cookie(
            {
                "name": "sessionid",
                "value": session_key,
                "path": "/",
                "secure": False,
            }
        )

    def wait_for(self, by, value, timeout=10):
        return WebDriverWait(self.selenium, timeout).until(
            EC.presence_of_element_located((by, value))
        )

    def wait_for_clickable(self, by, value, timeout=10):
        return WebDriverWait(self.selenium, timeout).until(
            EC.element_to_be_clickable((by, value))
        )


class AgencyAdminSeleniumTest(BaseSeleniumTest):
    """Tests the Django Admin agency screens, including the Website field."""

    def test_admin_agency_list_shows_website_column(self):
        """The Website column should appear in the admin agencies list."""
        self.selenium.get(self.live_server_url + "/admin/foreign_visits/agency/")
        header_row = self.wait_for(By.CSS_SELECTOR, "table thead tr")
        header_text = header_row.text
        self.assertIn("Website", header_text)

    def test_admin_create_agency_with_website(self):
        """Can create an agency through the admin with a website URL."""
        self.selenium.get(self.live_server_url + "/admin/foreign_visits/agency/add/")

        name_input = self.wait_for(By.ID, "id_name")
        name_input.send_keys("Test Donor Agency")

        website_input = self.selenium.find_element(By.ID, "id_website")
        website_input.send_keys("https://www.example-donor.org")

        save_btn = self.wait_for_clickable(
            By.CSS_SELECTOR, 'input[name="_save"]'
        )
        save_btn.click()

        # Should be redirected back to the changelist and show the new agency.
        self.wait_for(By.CSS_SELECTOR, ".object-tools")
        page_source = self.selenium.page_source
        self.assertIn("Test Donor Agency", page_source)
        self.assertIn("https://www.example-donor.org", page_source)


class FrontendVisitSeleniumTest(BaseSeleniumTest):
    """Tests the frontend Foreign Visit form: past dates and future-date validation."""

    def _open_add_visit(self):
        self.selenium.get(self.live_server_url + "/foreign-visits.html")
        # Wait for the form to load.
        self.wait_for(By.ID, "addVisitForm")

    def test_add_visit_with_past_dates(self):
        """
        Can enter approved dates in the past (e.g. Dec 15 when today is Dec 26).
        Uses 2026-12-15 to 2026-12-18 to avoid depending on the real today date.
        """
        self._open_add_visit()

        # Select employee (combo).
        employee_input = self.wait_for(By.ID, "visitEmployee")
        employee_input.click()
        employee_input.send_keys("NEA-9001")
        self.wait_for_clickable(By.CSS_SELECTOR, "#visitEmployeeCombo .combo-item").click()

        # Select directorate.
        directorate_select = self.selenium.find_element(By.ID, "visitSendingOffice")
        directorate_select.click()
        self.wait_for_clickable(
            By.XPATH, "//select[@id='visitSendingOffice']/option[not(@value='')][1]"
        ).click()

        # Select sending arrangement.
        arrangement_select = self.selenium.find_element(By.ID, "visitSendingArrangement")
        arrangement_select.click()
        self.wait_for_clickable(
            By.XPATH, "//select[@id='visitSendingArrangement']/option[@value='OWN_OFFICE']"
        ).click()

        # Destination country.
        country_input = self.selenium.find_element(By.ID, "visitCountry")
        country_input.send_keys("Japan")

        # Purpose.
        purpose_input = self.selenium.find_element(By.ID, "visitPurpose")
        purpose_input.send_keys("Official meeting")

        # Approved dates — in the past.
        from_input = self.selenium.find_element(By.ID, "visitFrom")
        from_input.send_keys("2026-12-15")
        to_input = self.selenium.find_element(By.ID, "visitTo")
        to_input.send_keys("2026-12-18")

        # TA / DA providers.
        ta_input = self.selenium.find_element(By.ID, "visitTa")
        ta_input.send_keys("NEA")
        self.wait_for_clickable(By.CSS_SELECTOR, "#visitTaCombo .combo-item").click()

        da_input = self.selenium.find_element(By.ID, "visitDa")
        da_input.send_keys("NEA")
        self.wait_for_clickable(By.CSS_SELECTOR, "#visitDaCombo .combo-item").click()

        # Submit.
        submit_btn = self.wait_for_clickable(By.XPATH, "//button[@type='submit']")
        submit_btn.click()

        # Should see a success message or the records tab.
        self.wait_for(By.ID, "addVisitMsg", timeout=15)

    def test_future_actual_date_is_rejected(self):
        """
        Entering an actual date in the future should show a validation error.
        """
        self._open_add_visit()

        # Fill required approved dates.
        from_input = self.selenium.find_element(By.ID, "visitFrom")
        from_input.send_keys("2026-12-15")
        to_input = self.selenium.find_element(By.ID, "visitTo")
        to_input.send_keys("2026-12-18")

        # Enter an actual date in the future (e.g. 2030).
        actual_from = self.selenium.find_element(By.ID, "visitActualFrom")
        actual_from.send_keys("2030-01-01")

        # Submit — should fail validation.
        submit_btn = self.wait_for_clickable(By.XPATH, "//button[@type='submit']")
        submit_btn.click()

        # Expect an error message near the actual departure field.
        error = self.wait_for(By.CSS_SELECTOR, "#addVisitMsg.error", timeout=10)
        self.assertTrue("future" in error.text.lower() or "invalid" in error.text.lower())


class InsightsSeleniumTest(BaseSeleniumTest):
    """Tests that the Insights & Reporting page renders its graphs."""

    def test_insights_graphs_render(self):
        self.selenium.get(self.live_server_url + "/insights.html")
        # Wait for at least one chart container to have content.
        self.wait_for(By.ID, "repFiscalMonthChart", timeout=15)
        chart = self.selenium.find_element(By.ID, "repFiscalMonthChart")
        # The chart should render an SVG (not be empty).
        svg = chart.find_elements(By.TAG_NAME, "svg")
        self.assertGreater(len(svg), 0, "Fiscal month chart should render an SVG")
