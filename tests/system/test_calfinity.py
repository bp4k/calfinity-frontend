"""Project 2 browser cases against the isolated LOCAL_RUN stack."""

import json
import os
import time
import unittest
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support import expected_conditions as conditions
from selenium.webdriver.support.ui import WebDriverWait


FRONTEND = "http://localhost:5173"
BACKEND = "http://localhost:8080/api/v1"
MEETING_DATE = date(2027, 4, 5)
CALENDAR_VIEW = '[aria-label="Calendar view"]'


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
        self.wait.until(conditions.visibility_of_element_located((By.CSS_SELECTOR, CALENDAR_VIEW)))

    def button(self, label):
        locator = (By.XPATH, f'//button[normalize-space(.)="{label}" or @aria-label="{label}"]')
        return self.wait.until(conditions.element_to_be_clickable(locator), f"Button: {label}")

    def choose_meeting_date(self):
        month_label = (By.CSS_SELECTOR, ".mini-month-title")
        displayed = self.wait.until(conditions.visibility_of_element_located(month_label)).text
        month = datetime.strptime(displayed, "%B %Y").date()
        distance = (MEETING_DATE.year - month.year) * 12 + MEETING_DATE.month - month.month
        arrow = "Next month" if distance > 0 else "Previous month"
        for _ in range(abs(distance)):
            self.button(arrow).click()
            self.wait.until(lambda browser: browser.find_element(*month_label).text != displayed)
            displayed = self.browser.find_element(*month_label).text
        picker = self.browser.find_element(By.CSS_SELECTOR, ".mini-month")
        day_locator = (By.CSS_SELECTOR, 'button[aria-label$="April 5, 2027"]')
        self.wait.until(lambda _: picker.find_element(*day_locator), f"April 5 in {displayed}").click()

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

    def form_input(self, label):
        locator = (By.XPATH, f'//input[@id=//label[normalize-space(.)="{label}"]/@for]')
        return self.wait.until(conditions.visibility_of_element_located(locator))

    def set_time(self, label, value):
        # Native time inputs expose different keyboard segments across browser locales.
        self.browser.execute_script("""
            const [input, value] = arguments;
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        """, self.form_input(label), value)

    def replace_title(self, title):
        self.form_input("Event title").send_keys(Keys.CONTROL, "a", title)

    def event(self, title):
        locator = (By.XPATH, f'//*[@aria-label="Calendar view"]//*[contains(@class, "rbc-event-content") and normalize-space(.)="{title}"]')
        return self.wait.until(conditions.visibility_of_element_located(locator))

    def assert_event_details(self, title, start, end):
        self.event(title).click()
        details = self.wait.until(conditions.visibility_of_element_located((By.CSS_SELECTOR, '[aria-label="Event details"]')))
        self.assertIn(title, details.text)
        self.assertIn(f"Apr 5, 2027, {start}", details.text)
        self.assertIn(f"Apr 5, 2027, {end}", details.text)

    def create_meeting(self):
        self.choose_meeting_date()
        self.button("New event").click()
        self.replace_title("Team Meeting")
        self.set_time("Start time", "10:00")
        self.set_time("End time", "11:00")
        self.button("Save event").click()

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
        self.open_work()
        self.create_meeting()
        self.assert_event_details("Team Meeting", "10:00 AM", "11:00 AM")

    def test_bb_04_event_persists_after_refresh(self):
        self.open_work()
        self.create_meeting()
        self.event("Team Meeting")
        self.browser.refresh()
        self.choose_meeting_date()
        self.assert_event_details("Team Meeting", "10:00 AM", "11:00 AM")

    def test_bb_05_edits_title_and_time(self):
        self.seed_event("Team Meeting", MEETING_DATE, "10:00", "11:00")
        self.open_work()
        self.choose_meeting_date()
        self.event("Team Meeting").click()
        self.button("Edit event").click()
        self.replace_title("Project Meeting")
        self.set_time("Start time", "11:00")
        self.set_time("End time", "12:00")
        self.button("Save event").click()
        self.assert_event_details("Project Meeting", "11:00 AM", "12:00 PM")
        self.assertNotIn("10:00 AM", self.browser.find_element(By.CSS_SELECTOR, '[aria-label="Event details"]').text)
        self.assertFalse(self.browser.find_elements(By.CSS_SELECTOR, '.rbc-event[title="Team Meeting"]'))

    def test_bb_06_deleted_event_stays_absent_after_refresh(self):
        event = self.seed_event("Team Meeting", MEETING_DATE, "10:00", "11:00")
        self.open_work()
        self.choose_meeting_date()
        self.event("Team Meeting").click()
        self.button("Delete event").click()
        self.button("Confirm delete event").click()
        empty = (By.XPATH, '//*[normalize-space(text())="No events in this range."]')
        self.wait.until(conditions.visibility_of_element_located(empty))
        self.browser.refresh()
        self.choose_meeting_date()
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
