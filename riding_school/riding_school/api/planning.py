"""Server-Seite der Plantafel (Seite „plantafel“): Woche laden und Zeitslots per Drag & Drop ändern.

Alle Änderungen laufen über ``doc.save()``, damit die Prüfungen in ``RSLessonSlot.validate``
(Reitlehrer und Pferd doppelt belegt) greifen. Jede Methode gibt den geänderten Slot in der Form
von ``get_board`` zurück, damit die Tafel ihn ohne Neuladen aktualisieren kann.
"""

from datetime import date, datetime, timedelta

import frappe
from frappe import _
from frappe.model.naming import make_autoname
from frappe.utils import add_days, cint, get_time, getdate

from riding_school.riding_school.doctype.rs_lesson_slot.rs_lesson_slot import slot_name_series

SLOT = "RS Lesson Slot"
WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
WEEKDAYS_DE = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]
SLOT_FIELDS = [
	"name",
	"slot_date",
	"start_time",
	"end_time",
	"instructor",
	"facility",
	"slot_type",
	"skill_level",
	"max_participants",
	"status",
]
# Felder, die die Tafel an einem Slot ändern darf (Status nur über set_slot_status)
EDITABLE = {"slot_date", "start_time", "end_time", "instructor", "facility", "slot_type", "skill_level", "max_participants"}
DEFAULT_MAX_PARTICIPANTS = {"Einzelstunde": 1, "Gruppenstunde": 4, "Event": 10}
DELETABLE_STATUS = {"Open", "Planned"}
RELEASABLE_STATUS = ("Open", "Planned")


# ---------------------------------------------------------------- Laden


@frappe.whitelist()
def get_board(week_start: str) -> dict:
	"""Alles, was die Tafel für eine Woche braucht."""
	frappe.has_permission(SLOT, "read", throw=True)
	monday = week_monday(week_start)
	sunday = add_days(monday, 6)

	config = frappe.get_cached_doc("RS Slot Config")
	settings = frappe.get_cached_doc("RS Settings")

	instructors = frappe.get_all(
		"RS Instructor", fields=["name", "full_name", "color"], order_by="full_name asc"
	)
	availability = frappe.get_all(
		"RS Instructor Availability",
		filters={"parenttype": "RS Instructor"},
		fields=["parent", "weekday", "from_time", "to_time"],
	)
	by_instructor = {}
	for a in availability:
		if a.weekday in WEEKDAYS_DE:
			by_instructor.setdefault(a.parent, []).append(
				{"weekday": WEEKDAYS_DE.index(a.weekday), "from": hhmm(a.from_time), "to": hhmm(a.to_time)}
			)
	for i in instructors:
		i.availability = by_instructor.get(i.name, [])

	slots = frappe.get_list(
		SLOT,
		filters={"slot_date": ["between", [monday, sunday]], "status": ["!=", "Cancelled"]},
		fields=SLOT_FIELDS,
		order_by="slot_date asc, start_time asc",
		limit_page_length=0,
	)

	return {
		"week_start": str(monday),
		"days": [
			{"date": str(add_days(monday, i)), "weekday": i}
			for i, field in enumerate(WEEKDAYS)
			if config.get(field)
		],
		"day_start": hhmm(config.day_start or "08:00:00"),
		"day_end": hhmm(config.day_end or "21:00:00"),
		"slot_duration": cint(config.slot_duration) or 45,
		"copy_participants_default": cint(settings.get("copy_participants_default")),
		"instructors": instructors,
		"facilities": frappe.get_all(
			"RS Facility", fields=["name", "facility_name", "facility_type"], order_by="facility_name asc"
		),
		"horses": frappe.get_all(
			"RS Horse", fields=["name", "horse_name", "status"], order_by="horse_name asc"
		),
		"riders": frappe.get_all(
			"RS Rider", fields=["name", "full_name", "skill_level"], order_by="full_name asc"
		),
		"slots": [slot_dict(s, participants) for s, participants in with_participants(slots)],
		"can_write": frappe.has_permission(SLOT, "write"),
		"can_create": frappe.has_permission(SLOT, "create"),
	}


# ---------------------------------------------------------------- Slots ändern


@frappe.whitelist()
def create_slot(
	slot_date: str,
	start_time: str,
	instructor: str | None = None,
	end_time: str | None = None,
	slot_type: str = "Einzelstunde",
	facility: str | None = None,
) -> dict:
	"""Neue Stunde aus der Palette, Status „Planned“."""
	if not end_time:
		end_time = add_minutes(start_time, cint(frappe.db.get_single_value("RS Slot Config", "slot_duration")) or 45)
	doc = frappe.get_doc(
		{
			"doctype": SLOT,
			"slot_date": slot_date,
			"start_time": start_time,
			"end_time": end_time,
			"instructor": instructor or None,
			"facility": facility or None,
			"slot_type": slot_type,
			"max_participants": DEFAULT_MAX_PARTICIPANTS.get(slot_type, 1),
			"status": "Planned",
		}
	)
	doc.insert()
	return changed(doc)


@frappe.whitelist()
def update_slot(name: str, changes: str | dict) -> dict:
	"""Slot verschieben, Dauer oder Eigenschaften ändern. Ändern sich Datum oder Startzeit,
	wird der Slot auf den passenden Nummernkreis umbenannt."""
	changes = frappe.parse_json(changes) or {}
	unknown = set(changes) - EDITABLE
	if unknown:
		frappe.throw(_("Diese Felder können auf der Plantafel nicht geändert werden: {0}").format(", ".join(sorted(unknown))))

	doc = frappe.get_doc(SLOT, name)
	doc.check_permission("write")
	if doc.status == "Completed":
		frappe.throw(_("Abgeschlossene Stunden können nicht mehr geändert werden."))
	if doc.status == "Cancelled":
		frappe.throw(_("Stornierte Stunden können nicht geändert werden."))

	old_week = week_monday(doc.slot_date)
	old_key = (getdate(doc.slot_date), get_time(doc.start_time))
	for field, value in changes.items():
		if field in ("instructor", "facility") and not value:
			value = None
		doc.set(field, value)
	doc.save()

	if (getdate(doc.slot_date), get_time(doc.start_time)) != old_key:
		doc = rename_to_series(doc)
	if week_monday(doc.slot_date) != old_week:
		notify(old_week)
	return changed(doc)


@frappe.whitelist()
def duplicate_slot(
	name: str, slot_date: str, start_time: str, instructor: str | None = None, with_participants: int = 0
) -> dict:
	"""Kopie eines Slots an anderer Stelle (Strg/Alt beim Ablegen)."""
	source = frappe.get_doc(SLOT, name)
	source.check_permission("read")
	doc = copy_of(source, slot_date, start_time, instructor, cint(with_participants))
	doc.insert()
	return changed(doc)


@frappe.whitelist()
def delete_slot(name: str) -> dict:
	"""Nur noch nicht freigegebene Slots; freigegebene oder gebuchte werden storniert."""
	doc = frappe.get_doc(SLOT, name)
	if doc.status not in DELETABLE_STATUS:
		frappe.throw(_("Nur Stunden im Status „Open“ oder „Planned“ können gelöscht werden. Bitte stornieren."))
	week = week_monday(doc.slot_date)
	frappe.delete_doc(SLOT, name)
	notify(week)
	return {"deleted": name}


# ---------------------------------------------------------------- Teilnehmer


@frappe.whitelist()
def add_participant(slot: str, rider: str | None = None, horse: str | None = None) -> dict:
	"""Reitschüler und/oder Pferd hinzufügen. Ein Pferd allein ersetzt in einer Einzelstunde das
	bisherige Pferd, sonst geht es an den ersten Teilnehmer ohne Pferd; gibt es keinen, entsteht
	eine Zeile nur mit Pferd."""
	if not rider and not horse:
		frappe.throw(_("Bitte Reitschüler oder Pferd angeben."))
	doc = frappe.get_doc(SLOT, slot)
	doc.check_permission("write")

	row = None
	if rider and not horse:
		# Reitschüler in eine vorgeplante Zeile nur mit Pferd setzen
		row = next((p for p in doc.participants if not p.rider), None)
		if row:
			row.rider = rider
	elif horse and not rider:
		if cint(doc.max_participants) <= 1 and doc.participants:
			# Einzelstunde: neues Pferd ersetzt das bisherige
			row = doc.participants[0]
		else:
			row = next((p for p in doc.participants if p.rider and not p.horse), None)
	if row:
		if horse:
			row.horse = horse
	else:
		doc.append("participants", {"rider": rider, "horse": horse})
	doc.save()
	return changed(doc)


@frappe.whitelist()
def update_participant(slot: str, row: str, rider: str | None = None, horse: str | None = None) -> dict:
	doc = frappe.get_doc(SLOT, slot)
	doc.check_permission("write")
	participant = participant_row(doc, row)
	participant.rider = rider or None
	participant.horse = horse or None
	doc.save()
	return changed(doc)


@frappe.whitelist()
def remove_participant(slot: str, row: str) -> dict:
	doc = frappe.get_doc(SLOT, slot)
	doc.check_permission("write")
	doc.remove(participant_row(doc, row))
	doc.save()
	return changed(doc)


# ---------------------------------------------------------------- Woche


@frappe.whitelist()
def copy_week(source_week_start: str, target_week_start: str, with_participants: int = 0) -> dict:
	"""Alle nicht stornierten Slots einer Woche in eine andere kopieren (Status „Planned“).
	Slots, die in der Zielwoche kollidieren, werden übersprungen und gemeldet."""
	frappe.has_permission(SLOT, "create", throw=True)
	source = week_monday(source_week_start)
	target = week_monday(target_week_start)
	if source == target:
		frappe.throw(_("Quell- und Zielwoche sind gleich."))
	offset = (target - source).days

	names = frappe.get_list(
		SLOT,
		filters={"slot_date": ["between", [source, add_days(source, 6)]], "status": ["!=", "Cancelled"]},
		pluck="name",
		order_by="slot_date asc, start_time asc",
		limit_page_length=0,
	)
	created, skipped = 0, []
	for name in names:
		src = frappe.get_doc(SLOT, name)
		doc = copy_of(src, add_days(src.slot_date, offset), src.start_time, src.instructor, cint(with_participants))
		doc.flags.quiet_facility = True
		frappe.db.savepoint("copy_slot")
		try:
			doc.insert()
			created += 1
		except frappe.ValidationError as e:
			frappe.db.rollback(save_point="copy_slot")
			frappe.clear_messages()
			skipped.append({"source": name, "date": str(doc.slot_date), "start": hhmm(doc.start_time), "reason": str(e)})
	notify(target)
	return {"created": created, "skipped": skipped}


@frappe.whitelist()
def release_week(week_start: str) -> dict:
	"""Alle offenen und geplanten Slots der Woche freigeben, damit Reitschüler sie buchen können."""
	monday = week_monday(week_start)
	names = frappe.get_list(
		SLOT,
		filters={"slot_date": ["between", [monday, add_days(monday, 6)]], "status": ["in", RELEASABLE_STATUS]},
		pluck="name",
		limit_page_length=0,
	)
	for name in names:
		doc = frappe.get_doc(SLOT, name)
		doc.check_permission("write")
		doc.db_set("status", "Released")
	notify(monday)
	return {"released": len(names)}


# ---------------------------------------------------------------- Hilfsfunktionen


def copy_of(source, slot_date, start_time, instructor, with_participants):
	duration = minutes(source.end_time) - minutes(source.start_time)
	doc = frappe.get_doc(
		{
			"doctype": SLOT,
			"slot_date": slot_date,
			"start_time": start_time,
			"end_time": add_minutes(start_time, duration),
			"instructor": instructor or None,
			"facility": source.facility,
			"slot_type": source.slot_type,
			"skill_level": source.skill_level,
			"max_participants": source.max_participants,
			"status": "Planned",
		}
	)
	if with_participants:
		for p in source.participants:
			doc.append("participants", {"rider": p.rider, "horse": p.horse})
	return doc


def rename_to_series(doc):
	"""Slot nach Verschieben auf den Nummernkreis von Datum und Startzeit umbenennen."""
	new_name = make_autoname(slot_name_series(doc.slot_date, doc.start_time), doc=doc)
	frappe.rename_doc(SLOT, doc.name, new_name, force=True, show_alert=False)
	return frappe.get_doc(SLOT, new_name)


def participant_row(doc, row):
	participant = next((p for p in doc.participants if p.name == row), None)
	if not participant:
		frappe.throw(_("Teilnehmer nicht gefunden."))
	return participant


def changed(doc) -> dict:
	"""Slot in der Form von get_board zurückgeben und andere Tafeln benachrichtigen."""
	notify(week_monday(doc.slot_date))
	return slot_dict(
		frappe._dict({f: doc.get(f) for f in SLOT_FIELDS}),
		[frappe._dict(name=p.name, rider=p.rider, horse=p.horse, confirmed=p.confirmed) for p in doc.participants],
	)


def notify(monday):
	frappe.publish_realtime("rs_board_update", {"week_start": str(monday)}, after_commit=True)


def with_participants(slots):
	rows = frappe.get_all(
		"RS Slot Participant",
		filters={"parenttype": SLOT, "parent": ["in", [s.name for s in slots] or [""]]},
		fields=["name", "parent", "rider", "horse", "confirmed"],
		order_by="idx asc",
	)
	by_slot = {}
	for r in rows:
		by_slot.setdefault(r.parent, []).append(r)
	return [(s, by_slot.get(s.name, [])) for s in slots]


def slot_dict(s, participants) -> dict:
	return {
		"name": s.name,
		"date": str(getdate(s.slot_date)),
		"start": hhmm(s.start_time),
		"end": hhmm(s.end_time),
		"instructor": s.instructor,
		"facility": s.facility,
		"slot_type": s.slot_type,
		"skill_level": s.skill_level,
		"max_participants": s.max_participants,
		"status": s.status,
		"participants": [
			{"row": p.name, "rider": p.rider, "horse": p.horse, "confirmed": p.confirmed} for p in participants
		],
	}


def week_monday(value) -> date:
	d = getdate(value)
	return d - timedelta(days=d.weekday())


def hhmm(value) -> str:
	return get_time(value).strftime("%H:%M")


def minutes(value) -> int:
	t = get_time(value)
	return t.hour * 60 + t.minute


def add_minutes(value, delta: int) -> str:
	t = datetime.combine(date.today(), get_time(value)) + timedelta(minutes=delta)
	return t.strftime("%H:%M:%S")
