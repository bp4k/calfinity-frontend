"""Project 2 browser cases against the isolated LOCAL_RUN stack."""

import json
import os
import time
import unittest
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from selenium import webdriver
from selenium.common.exceptions import TimeoutException
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as conditions
from selenium.webdriver.support.ui import WebDriverWait


FRONTEND = "http://localhost:5173"
BACKEND = "http://localhost:8080/api/v1"
MEETING_DATE = date(2027, 4, 5)
CALENDAR_VIEW = '[aria-label="Calendar view"]'
EVENT_CONTENT = f"{CALENDAR_VIEW} .rbc-event-content"


def request(url, method="GET", data=None, headers=None):
    with urlopen(Request(url, data=data, headers=headers or {}, method=method), timeout=10) as response:
        body = response.read()
        return json.loads(body) if body else None


def source_date(day, clock):
    return {"year": day.year, "month": day.month, "day": day.day, "time": clock}


class CalfinitySystemTests(unittest.TestCase):
    def setUp(self):
        token_url = os.environ["IDP_URI"] + "/protocol/openid-connect/token"
        form = urlencode({
            "grant_type": "password",
            "client_id": os.environ["IDP_CLIENT_ID"],
            "client_secret": os.environ["IDP_CLIENT_SECRET"],
            "username": "alex",
            "password": "password",
        }).encode()
        self.token = request(token_url, "POST", form)["access_token"]
        self.calendar = self.api("calendars", "POST", {"name": "Work", "type": "GROUP"})
        self.addCleanup(self.api, f"calendars/{self.calendar['id']}", "DELETE")

        options = webdriver.ChromeOptions()
        options.add_argument("--headless")
        options.add_argument("--window-size=1440,1080")
        options.add_argument("--lang=en-US")
        options.page_load_strategy = "eager"
        self.browser = webdriver.Chrome(options=options)
        self.addCleanup(self.browser.quit)
        self.browser.execute_cdp_cmd("Emulation.setTimezoneOverride", {"timezoneId": "UTC"})
        self.browser.execute_cdp_cmd("Emulation.setEmulatedMedia", {
            "features": [{"name": "prefers-reduced-motion", "value": "reduce"}],
        })
        self.browser.execute_cdp_cmd("Page.addScriptToEvaluateOnNewDocument", {
            "source": """
                window.calfinityTestErrors = [];
                window.addEventListener('error', event => {
                    if (event.message) window.calfinityTestErrors.push(event.message);
                });
            """,
        })
        self.wait = WebDriverWait(self.browser, 15, poll_frequency=0.05)

    def api(self, path, method="GET", payload=None):
        headers = {"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"}
        data = json.dumps(payload).encode() if payload is not None else None
        return request(f"{BACKEND}/{path}", method, data, headers)

    def sign_in(self, password="password"):
        self.browser.get(FRONTEND)
        self.button("Sign in to Calfinity").click()
        self.wait.until(conditions.visibility_of_element_located((By.ID, "username"))).send_keys("alex")
        self.browser.find_element(By.ID, "password").send_keys(password)
        self.browser.find_element(By.ID, "kc-login").click()

    def open_work(self):
        self.sign_in()
        ready = (By.CSS_SELECTOR, f'{CALENDAR_VIEW}[aria-busy="false"]')
        self.wait_for(conditions.visibility_of_element_located(ready), "Calendar finished loading")

    def button(self, label):
        locator = (By.XPATH, f'//button[normalize-space(.)="{label}" or @aria-label="{label}"]')
        return self.wait_for(conditions.element_to_be_clickable(locator), f"Button: {label}")

    def activate(self, label):
        # Activate the visible control without pointer movement dismissing a calendar popover.
        self.browser.execute_script("arguments[0].click()", self.button(label))

    def wait_for(self, condition, description):
        try:
            return self.wait.until(condition, description)
        except TimeoutException as exc:
            state = self.browser.execute_script("""
                return {
                    dialogs: [...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map(
                        node => ({label: node.getAttribute('aria-label'), text: node.innerText})
                    ),
                    inputs: [...document.querySelectorAll('input')].map(node => node.id),
                    alerts: [...document.querySelectorAll('[role=alert]')].map(node => node.innerText),
                    errors: window.calfinityTestErrors || [],
                };
            """)
            raise AssertionError(f"{description} was unavailable. Browser state: {state}") from exc

    def open_meeting_week(self):
        # Open the plan's April 2027 calendar week on every run and after reload.
        # Date.now() remains real for OAuth expiry and elapsed-time measurements.
        anchor = json.dumps(f"{MEETING_DATE.isoformat()}T08:00:00Z")
        self.browser.execute_cdp_cmd("Page.addScriptToEvaluateOnNewDocument", {
            "source": f"""
                if (location.origin === {json.dumps(FRONTEND)}) {{
                    window.Date = new Proxy(Date, {{
                        construct(target, args, newTarget) {{
                            return Reflect.construct(target, args.length ? args : [{anchor}], newTarget);
                        }},
                    }});
                }}
            """,
        })
        self.open_work()

    def seed_event(self, title, day, start, end):
        return self.api("events", "POST", {
            "calendarId": self.calendar["id"],
            "title": title,
            "allDay": False,
            "timeZone": "UTC",
            "sourceSystem": "GREGORIAN",
            "sourceStart": source_date(day, start),
            "sourceEnd": source_date(day, end),
        })

    def editor_input(self, field):
        locator = (By.CSS_SELECTOR, f'[aria-label="Event editor"] input[id$="-{field}"]')
        return self.wait_for(conditions.visibility_of_element_located(locator), f"Event editor input: {field}")

    def set_editor_value(self, field, value):
        # Drive React's change handler even for the browser's segmented time inputs.
        self.browser.execute_script("""
            const [input, value] = arguments;
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        """, self.editor_input(field), value)

    def event(self, title):
        locator = (
            By.XPATH,
            f'//*[@aria-label="Calendar view"]//*[contains(@class, "rbc-event-content") and normalize-space(.)="{title}"]',
        )
        return self.wait_for(
            conditions.visibility_of_element_located(locator),
            f"Visible event: {title}",
        )

    def open_event_details(self, title):
        # Select the event itself even when the calendar clips its title in a short slot.
        self.browser.execute_script("arguments[0].closest('.rbc-event').click()", self.event(title))
        details = self.wait.until(conditions.visibility_of_element_located((By.CSS_SELECTOR, '[aria-label="Event details"]')))
        self.assertIn(title, details.text)
        return details

    def assert_event_details(self, title, start, end):
        details = self.open_event_details(title)
        self.assertIn(f"Apr 5, 2027, {start}", details.text)
        self.assertIn(f"Apr 5, 2027, {end}", details.text)

    def create_meeting(self):
        self.activate("New event")
        self.set_editor_value("title", "Team Meeting")
        self.set_editor_value("start-time", "10:00")
        self.set_editor_value("end-time", "11:00")
        self.activate("Save event")

    def test_bb_01_valid_credentials_open_owned_calendar(self):
        self.open_work()
        self.assertIn("Work", self.browser.find_element(By.ID, "calendar-sidebar").text)
        self.assertTrue(self.browser.find_element(By.CSS_SELECTOR, '[aria-label="Account menu"]').is_displayed())

    def test_bb_02_invalid_credentials_show_error_without_calendars(self):
        self.sign_in("incorrect-password")
        self.wait.until(
            conditions.text_to_be_present_in_element((By.TAG_NAME, "body"), "Invalid username or password"),
            "Keycloak must report a credential error",
        )
        self.assertFalse(self.browser.find_elements(By.CSS_SELECTOR, CALENDAR_VIEW))
        self.browser.get(FRONTEND)
        self.button("Sign in to Calfinity")
        self.assertFalse(self.browser.find_elements(By.CSS_SELECTOR, CALENDAR_VIEW))

    def test_bb_03_creates_timed_event(self):
        self.open_meeting_week()
        self.create_meeting()
        self.assert_event_details("Team Meeting", "10:00 AM", "11:00 AM")

    def test_bb_04_event_persists_after_refresh(self):
        self.open_meeting_week()
        self.create_meeting()
        self.event("Team Meeting")
        self.browser.refresh()
        self.assert_event_details("Team Meeting", "10:00 AM", "11:00 AM")

    def test_bb_05_edits_title_and_time(self):
        self.seed_event("Team Meeting", MEETING_DATE, "10:00", "11:00")
        self.open_meeting_week()
        self.open_event_details("Team Meeting")
        self.activate("Edit event")
        self.set_editor_value("title", "Project Meeting")
        self.set_editor_value("start-time", "11:00")
        self.set_editor_value("end-time", "12:00")
        self.activate("Save event")
        self.assert_event_details("Project Meeting", "11:00 AM", "12:00 PM")
        self.assertNotIn("10:00 AM", self.browser.find_element(By.CSS_SELECTOR, '[aria-label="Event details"]').text)
        displayed = self.browser.find_elements(By.CSS_SELECTOR, EVENT_CONTENT)
        self.assertNotIn("Team Meeting", {element.text for element in displayed})

    def test_bb_06_deleted_event_stays_absent_after_refresh(self):
        event = self.seed_event("Team Meeting", MEETING_DATE, "10:00", "11:00")
        self.open_meeting_week()
        self.open_event_details("Team Meeting")
        self.activate("Delete event")
        self.activate("Confirm delete event")
        empty = (By.XPATH, '//*[normalize-space(text())="No events in this range."]')
        self.wait.until(conditions.visibility_of_element_located(empty))
        self.browser.refresh()
        self.wait.until(conditions.visibility_of_element_located(empty))
        stored = self.api(f"calendars/{self.calendar['id']}/events")
        self.assertNotIn(event["id"], {item["id"] for item in stored})

    def test_bb_18_five_browser_loads_of_100_stored_events(self):
        start = datetime.now(timezone.utc).replace(hour=9, minute=0, second=0, microsecond=0)
        titles = {f"Load test event {index}" for index in range(1, 101)}
        for index, title in enumerate(sorted(titles)):
            begins = start + timedelta(minutes=5 * index)
            ends = begins + timedelta(minutes=5)
            self.seed_event(title, begins.date(), begins.strftime("%H:%M"), ends.strftime("%H:%M"))
        self.open_work()
        for attempt in range(1, 6):
            with self.subTest(attempt=attempt):
                began = time.perf_counter()
                self.browser.refresh()
                self.wait.until(lambda browser: titles.issubset(set(browser.execute_script("""
                    return Array.from(document.querySelectorAll(
                        '[aria-label="Calendar view"] .rbc-event-content'
                    ), event => event.textContent.trim());
                """))))
                duration = time.perf_counter() - began
                print(f"BB-18 load {attempt}: {duration:.3f}s", flush=True)
                self.assertLess(duration, 2.0)
