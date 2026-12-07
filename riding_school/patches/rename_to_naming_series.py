"""Bestehende Zeitslots, Buchungen und Zeitkarten von Zufallsnamen auf Nummernkreise umbenennen.

- RS Lesson Slot: ZS-JJJJMMTT-HHMM-NN (Datum, Startzeit, laufende Nr. paralleler Slots)
- RS Booking:     BU-<Geschäftsjahr>-NNNNN (nach Anlagedatum, fortlaufend je Geschäftsjahr)
- RS Time Card:   ZK-<Geschäftsjahr>-NNNNN (wie Buchungen)

Die Nummern werden über make_autoname vergeben, damit die Zähler (tabSeries) für neue
Datensätze nahtlos weiterlaufen. Bereits umbenannte Datensätze werden übersprungen.
"""

import re

import frappe
from frappe.model.naming import make_autoname
from frappe.utils import getdate

from riding_school.riding_school.doctype.rs_lesson_slot.rs_lesson_slot import slot_name_series


def execute():
    rename_all(
        "RS Lesson Slot",
        r"^ZS-\d{8}-\d{4}-\d{2,}$",
        ["slot_date", "start_time"],
        "slot_date asc, start_time asc, creation asc",
        lambda d: slot_name_series(d.slot_date, d.start_time),
    )
    for doctype, prefix in (("RS Time Card", "ZK"), ("RS Booking", "BU")):
        rename_all(
            doctype,
            rf"^{prefix}-[^-]+-\d{{5,}}$",
            [],
            "creation asc",
            lambda d, prefix=prefix: f"{prefix}-{fiscal_year(d.creation)}-.#####",
        )


def rename_all(doctype, done_pattern, fields, order_by, series_for):
    docs = frappe.get_all(doctype, fields=["name", "creation", *fields], order_by=order_by)
    for d in docs:
        if re.match(done_pattern, d.name):
            continue
        new_name = make_autoname(series_for(d))
        frappe.rename_doc(doctype, d.name, new_name, force=True, show_alert=False)


def fiscal_year(date):
    """Name des Geschäftsjahres zum Datum, wie .FY. im Nummernkreis; ohne Geschäftsjahr das Kalenderjahr."""
    from erpnext.accounts.utils import FiscalYearError, get_fiscal_year

    try:
        return get_fiscal_year(date=getdate(date))[0]
    except FiscalYearError:
        return str(getdate(date).year)
