// Plantafel: Woche je Reitlehrer, Stunden per Drag & Drop planen.
// Drag & Drop mit Pointer Events (Maus, Touch, Stift), Raster 15 Minuten.

const API = "riding_school.riding_school.api.planning.";
const SNAP = 15;
const LANE_HEIGHT = 70;
const STATUS_LABELS = {
	Open: "Offen",
	Planned: "Geplant",
	Released: "Freigegeben",
	Booked: "Gebucht",
	Completed: "Abgeschlossen",
};
// Status: Symbol auf dem Kärtchen und Erklärung in der Legende
const STATUS_INFO = {
	Open: ["circle-dashed", "noch nicht eingeplant"],
	Planned: ["clock", "eingeplant, für Reitschüler noch nicht sichtbar"],
	Released: ["globe", "freigegeben, Reitschüler können buchen"],
	Booked: ["check", "ausgebucht"],
	Completed: ["check-check", "stattgefunden"],
};
const TYPE_ICONS = { Einzelstunde: "user", Gruppenstunde: "users", Event: "star" };
const SKILL_LEVELS = ["", "Beginner", "Intermediate", "Advanced", "Competition"];
const SKILL_LABELS = { Beginner: "Anfänger", Intermediate: "Fortgeschritten", Advanced: "Erfahren", Competition: "Turnier" };
const HORSE_STATUS = { Active: "verfügbar", Sick: "krank", Vacation: "Urlaub" };
const FALLBACK_COLORS = ["#4e79a7", "#f28e2b", "#59a14f", "#e15759", "#b07aa1", "#76b7b2", "#edc948", "#9c755f"];
const WEEKDAY_NAMES = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

frappe.pages["plantafel"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({ parent: wrapper, title: "Plantafel", single_column: true });
	wrapper.board = new PlanBoard(page, wrapper);
};

frappe.pages["plantafel"].on_page_show = function (wrapper) {
	const week = frappe.route_options && frappe.route_options.week_start;
	if (week && wrapper.board) {
		frappe.route_options = null;
		wrapper.board.load(week);
	}
};

class PlanBoard {
	constructor(page, wrapper) {
		this.page = page;
		this.wrapper = wrapper;
		this.view = window.innerWidth < 768 ? "day" : "week";
		this.day_index = 0;
		this.px_per_hour = null; // null = an die Breite anpassen
		this.side_open = window.innerWidth >= 992;
		this.make();
		this.bind();
		const week = (frappe.route_options && frappe.route_options.week_start) || frappe.datetime.get_today();
		frappe.route_options = null;
		this.load(week);
	}

	// ------------------------------------------------------------ Aufbau

	make() {
		this.page.set_primary_action("Woche freigeben", () => this.release_week(), "send");
		this.page.set_secondary_action("Woche übernehmen…", () => this.copy_week_dialog());
		this.page.add_menu_item("Slot-Konfiguration", () => frappe.set_route("Form", "RS Slot Config"));
		this.page.add_menu_item("Kalenderansicht", () => frappe.set_route("List", "RS Lesson Slot", "Calendar"));

		this.$root = $(`
			<div class="pt-root">
				<div class="pt-toolbar">
					<div class="pt-nav">
						<button class="btn btn-default btn-sm pt-prev" title="Zurück">${frappe.utils.icon("chevron-left", "sm")}</button>
						<button class="btn btn-default btn-sm pt-today">Heute</button>
						<button class="btn btn-default btn-sm pt-next" title="Weiter">${frappe.utils.icon("chevron-right", "sm")}</button>
						<span class="pt-title"></span>
					</div>
					<div class="pt-tools">
						<div class="btn-group pt-views">
							<button class="btn btn-default btn-sm" data-view="week">Woche</button>
							<button class="btn btn-default btn-sm" data-view="day">Tag</button>
						</div>
						<div class="btn-group pt-zoom">
							<button class="btn btn-default btn-sm" data-zoom="-1" title="Verkleinern">${frappe.utils.icon("minus", "sm")}</button>
							<button class="btn btn-default btn-sm" data-zoom="0" title="Einpassen">${frappe.utils.icon("maximize-2", "sm")}</button>
							<button class="btn btn-default btn-sm" data-zoom="1" title="Vergrößern">${frappe.utils.icon("plus", "sm")}</button>
						</div>
						<button class="btn btn-default btn-sm pt-side-toggle">${frappe.utils.icon("panel-right", "sm")} Leiste</button>
					</div>
				</div>
				<div class="pt-days-nav"></div>
				<div class="pt-main">
					<div class="pt-scroll"><div class="pt-grid"></div></div>
					<aside class="pt-side"></aside>
				</div>
				<div class="pt-legend">
					<div class="pt-legend-row">
						<span class="pt-legend-title">Farbe</span>
						<span class="pt-legend-item">= Reitlehrer</span>
						<span class="pt-legend-title">Symbol unten links</span>
						${Object.entries(STATUS_INFO)
							.filter(([s]) => s !== "Open") // „Offen“ entsteht nur noch bei alten Stunden
							.map(
								([s, [icon, text]]) => `<span class="pt-legend-item" title="${text}">
									<span class="pt-legend-icon">${frappe.utils.icon(icon, "sm")}</span>
									<b>${STATUS_LABELS[s]}</b><span class="pt-legend-text">${text}</span></span>`
							)
							.join("")}
					</div>
					<div class="pt-legend-row pt-legend-hint">
						<span class="pt-legend-title">Bedienung</span>
						Stunde ziehen = verschieben · mit Strg/Alt loslassen = kopieren · rechten Rand ziehen = Dauer ·
						Doppelklick auf freie Fläche = neue Stunde · Klick auf Stunde = Details
					</div>
				</div>
			</div>
		`).appendTo(this.page.body);

		this.$grid = this.$root.find(".pt-grid");
		this.$scroll = this.$root.find(".pt-scroll");
		this.$side = this.$root.find(".pt-side");
	}

	bind() {
		this.$root.find(".pt-prev").on("click", () => this.shift(-1));
		this.$root.find(".pt-next").on("click", () => this.shift(1));
		this.$root.find(".pt-today").on("click", () => this.load(frappe.datetime.get_today()));
		this.$root.find(".pt-views button").on("click", (e) => {
			this.view = $(e.currentTarget).data("view");
			this.render();
		});
		this.$root.find(".pt-zoom button").on("click", (e) => this.zoom(+$(e.currentTarget).data("zoom")));
		this.$root.find(".pt-side-toggle").on("click", () => {
			this.side_open = !this.side_open;
			this.render();
		});
		this.$root.on("click", ".pt-day-tab", (e) => {
			this.day_index = +$(e.currentTarget).data("index");
			this.render();
		});

		// Ziehen: auf der Tafel (Slots, Größe) und aus der Leiste (Chips)
		this.$root[0].addEventListener("pointerdown", (e) => this.pointer_down(e));
		this.$grid.on("dblclick", ".pt-cell", (e) => {
			if ($(e.target).closest(".pt-slot").length || !this.data.can_create) return;
			const cell = e.currentTarget;
			const start = this.time_at(cell, e.clientX, 0, this.data.slot_duration);
			this.create_slot("Einzelstunde", cell, start);
		});
		this.$grid.on("click", ".pt-slot", (e) => {
			if (this.suppress_click) return;
			this.open_slot($(e.currentTarget).data("name"));
		});
		this.$side.on("input", ".pt-search", (e) => {
			this.search = e.target.value.toLowerCase();
			this.render_side();
		});
		this.$side.on("click", ".pt-tab", (e) => {
			this.side_tab = $(e.currentTarget).data("tab");
			this.render_side();
		});

		$(window).on("resize.plantafel", frappe.utils.debounce(() => this.render(), 150));
		frappe.realtime.on("rs_board_update", (msg) => {
			if (!this.data || msg.week_start !== this.data.week_start) return;
			if (Date.now() - (this.last_own_change || 0) < 2000) return;
			this.reload_soon();
		});
	}

	// ------------------------------------------------------------ Daten

	load(date) {
		return frappe
			.call({ method: API + "get_board", args: { week_start: date } })
			.then((r) => {
				this.data = r.message;
				this.index_data();
				if (this.day_index >= this.data.days.length) this.day_index = 0;
				if (this.view === "day") this.pick_today();
				this.render();
			});
	}

	reload_soon() {
		clearTimeout(this.reload_timer);
		this.reload_timer = setTimeout(() => this.load(this.data.week_start), 400);
	}

	shift(direction) {
		if (this.view === "day" && this.data) {
			const next = this.day_index + direction;
			if (next >= 0 && next < this.data.days.length) {
				this.day_index = next;
				return this.render();
			}
			this.day_index = direction > 0 ? 0 : 99;
		}
		this.load(frappe.datetime.add_days(this.data.week_start, 7 * direction)).then(() => {
			if (this.day_index === 99) this.day_index = this.data.days.length - 1;
			this.render();
		});
	}

	pick_today() {
		const today = frappe.datetime.get_today();
		const i = this.data.days.findIndex((d) => d.date === today);
		if (i >= 0) this.day_index = i;
	}

	index_data() {
		const d = this.data;
		this.instructors = {};
		d.instructors.forEach((i, n) => {
			i.color = i.color || FALLBACK_COLORS[n % FALLBACK_COLORS.length];
			this.instructors[i.name] = i;
		});
		this.riders = Object.fromEntries(d.riders.map((r) => [r.name, r]));
		this.horses = Object.fromEntries(d.horses.map((h) => [h.name, h]));
		this.facilities = Object.fromEntries(d.facilities.map((f) => [f.name, f]));

		// sichtbarer Zeitbereich: Konfiguration, auf Stunden mit Daten erweitert
		let from = to_min(d.day_start);
		let to = to_min(d.day_end);
		d.slots.forEach((s) => {
			from = Math.min(from, to_min(s.start));
			to = Math.max(to, to_min(s.end));
		});
		this.day_from = Math.floor(from / 60) * 60;
		this.day_to = Math.ceil(to / 60) * 60;
	}

	replace_slot(old_name, slot) {
		const i = this.data.slots.findIndex((s) => s.name === old_name);
		const in_week = slot && this.data.days.some((d) => d.date === slot.date);
		if (i >= 0) {
			if (in_week) this.data.slots[i] = slot;
			else this.data.slots.splice(i, 1);
		} else if (in_week) {
			this.data.slots.push(slot);
		}
		this.last_own_change = Date.now();
		this.render();
	}

	call(method, args) {
		this.last_own_change = Date.now();
		return frappe.call({ method: API + method, args }).catch(() => {
			// Fehlermeldung zeigt frappe; Tafel auf Serverstand zurücksetzen
			this.load(this.data.week_start);
			return Promise.reject();
		});
	}

	// ------------------------------------------------------------ Darstellung

	render() {
		if (!this.data) return;
		const d = this.data;
		const days = this.view === "day" ? [d.days[this.day_index]].filter(Boolean) : d.days;
		this.$root.toggleClass("pt-view-day", this.view === "day");
		this.$root.find(".pt-views button").each((_, b) => $(b).toggleClass("active", $(b).data("view") === this.view));
		this.$root.find(".pt-main").toggleClass("pt-side-open", this.side_open);
		this.page.btn_primary.toggle(!!d.can_write);
		this.page.btn_secondary.toggle(!!d.can_create);

		this.render_title(days);
		this.render_day_tabs();

		const hours = (this.day_to - this.day_from) / 60;
		const name_width = window.innerWidth < 768 ? 96 : 170;
		const available = this.$scroll.width() - name_width - 2;
		// Woche: ein Tag füllt gut drei Viertel der Breite, der nächste ist angeschnitten (scrollen)
		const fit = this.view === "day" ? available / hours : (available * 0.82) / hours;
		const min = 40;
		const pph = Math.max(this.px_per_hour || fit, min);
		this.pph = pph;
		const day_width = Math.floor(pph * hours);

		const grid = this.$grid[0];
		grid.style.setProperty("--pt-day-width", `${day_width}px`);
		grid.style.setProperty("--pt-name-width", `${name_width}px`);
		grid.style.setProperty("--pt-hour-width", `${pph}px`);

		const rows = [...d.instructors.map((i) => i.name), ""];
		let html = `<div class="pt-row pt-head"><div class="pt-name"></div>`;
		for (const day of days) {
			html += `<div class="pt-day-head" style="width:${day_width}px">
				<div class="pt-day-title ${day.date === frappe.datetime.get_today() ? "pt-today-col" : ""}">
					${WEEKDAY_NAMES[day.weekday]} <span class="text-muted">${frappe.datetime.str_to_user(day.date)}</span>
				</div>
				<div class="pt-hours">${this.hour_labels(pph)}</div>
			</div>`;
		}
		html += `</div>`;

		for (const instructor of rows) {
			const lanes_per_day = days.map((day) => this.lanes(day.date, instructor));
			const lane_count = Math.max(1, ...lanes_per_day.map((l) => l.count));
			if (!instructor && !lanes_per_day.some((l) => l.items.length) && !d.can_create) continue;
			html += `<div class="pt-row" style="height:${lane_count * LANE_HEIGHT + 8}px">${this.name_cell(instructor, days)}`;
			days.forEach((day, n) => {
				html += `<div class="pt-cell" data-date="${day.date}" data-instructor="${instructor}" style="width:${day_width}px">
					${this.availability(instructor, day)}
					${lanes_per_day[n].items.map(({ slot, lane }) => this.slot_card(slot, lane)).join("")}
				</div>`;
			});
			html += `</div>`;
		}
		grid.innerHTML = html;
		this.render_side();
		this.scroll_to_today(days, day_width);
	}

	// beim ersten Anzeigen einer Woche zum heutigen (sonst ersten) Tag scrollen
	scroll_to_today(days, day_width) {
		if (this.view !== "week" || this.scrolled_week === this.data.week_start) return;
		this.scrolled_week = this.data.week_start;
		const i = days.findIndex((d) => d.date === frappe.datetime.get_today());
		this.$scroll[0].scrollLeft = Math.max(i, 0) * day_width;
	}

	render_title(days) {
		const first = this.data.days[0];
		const last = this.data.days[this.data.days.length - 1];
		const week = moment(this.data.week_start).isoWeek();
		let title = `KW ${week}`;
		if (first && last) {
			title += ` · ${frappe.datetime.str_to_user(first.date)} – ${frappe.datetime.str_to_user(last.date)}`;
		}
		const count = this.data.slots.length;
		const planned = this.data.slots.filter((s) => ["Open", "Planned"].includes(s.status)).length;
		title += ` <span class="text-muted pt-count">${count} Stunden${planned ? `, ${planned} noch nicht freigegeben` : ""}</span>`;
		this.$root.find(".pt-title").html(title);
	}

	render_day_tabs() {
		const $nav = this.$root.find(".pt-days-nav");
		if (this.view !== "day") return $nav.empty().hide();
		$nav.show().html(
			this.data.days
				.map(
					(d, i) => `<button class="btn btn-xs pt-day-tab ${i === this.day_index ? "btn-primary" : "btn-default"}" data-index="${i}">
						${WEEKDAY_NAMES[d.weekday].slice(0, 2)} ${moment(d.date).format("DD.MM.")}</button>`
				)
				.join("")
		);
	}

	hour_labels(pph) {
		const every = pph < 30 ? 2 : 1;
		let html = "";
		for (let m = this.day_from; m < this.day_to; m += 60) {
			const h = m / 60;
			html += `<span style="width:${pph}px">${(h - this.day_from / 60) % every === 0 ? h : ""}</span>`;
		}
		return html;
	}

	name_cell(instructor, days) {
		if (!instructor) {
			return `<div class="pt-name"><span class="pt-dot" style="background:var(--gray-400)"></span><div><div class="pt-name-label">Ohne Reitlehrer</div></div></div>`;
		}
		const i = this.instructors[instructor];
		const dates = new Set(days.map((d) => d.date));
		const minutes = this.data.slots
			.filter((s) => s.instructor === instructor && dates.has(s.date))
			.reduce((sum, s) => sum + to_min(s.end) - to_min(s.start), 0);
		return `<div class="pt-name" title="${frappe.utils.escape_html(i.full_name)}">
			<span class="pt-dot" style="background:${i.color}"></span>
			<div><div class="pt-name-label">${frappe.utils.escape_html(i.full_name)}</div>
			<div class="pt-name-sub">${fmt_hours(minutes)}</div></div>
		</div>`;
	}

	availability(instructor, day) {
		if (!instructor) return "";
		return (this.instructors[instructor].availability || [])
			.filter((a) => a.weekday === day.weekday)
			.map((a) => {
				const [left, width] = this.span(a.from, a.to);
				return `<div class="pt-avail" style="left:${left}px;width:${width}px"></div>`;
			})
			.join("");
	}

	lanes(date, instructor) {
		const slots = this.data.slots
			.filter((s) => s.date === date && (s.instructor || "") === instructor)
			.sort((a, b) => a.start.localeCompare(b.start));
		const ends = [];
		const items = slots.map((slot) => {
			let lane = ends.findIndex((end) => end <= to_min(slot.start));
			if (lane < 0) lane = ends.length;
			ends[lane] = to_min(slot.end);
			return { slot, lane };
		});
		return { items, count: ends.length };
	}

	slot_card(s, lane) {
		const [left, width] = this.span(s.start, s.end);
		const color = s.instructor ? this.instructors[s.instructor]?.color : "var(--gray-500)";
		const people = s.participants
			.map((p) => {
				const rider = p.rider ? this.riders[p.rider]?.full_name || p.rider : "";
				const horse = p.horse ? this.horses[p.horse]?.horse_name || p.horse : "";
				return [rider, horse].filter(Boolean).join(" · ");
			})
			.filter(Boolean);
		const facility = s.facility ? this.facilities[s.facility]?.facility_name || s.facility : "";
		const free = (s.max_participants || 1) - s.participants.filter((p) => p.rider).length;
		const tooltip = [
			`${s.start}–${s.end} ${s.slot_type || ""}`,
			s.instructor ? this.instructors[s.instructor]?.full_name : "Ohne Reitlehrer",
			facility,
			...people,
			STATUS_LABELS[s.status] || s.status,
		]
			.filter(Boolean)
			.join("\n");
		const fixed = s.status === "Completed" || !this.data.can_write;
		const group = (s.max_participants || 1) > 1;
		const seats = group ? `<span class="pt-seats">${s.max_participants - free}/${s.max_participants}</span>` : "";
		return `<div class="pt-slot pt-status-${s.status} ${fixed ? "pt-fixed" : ""} ${width < 60 ? "pt-narrow" : ""}"
				data-name="${s.name}" title="${frappe.utils.escape_html(tooltip)}"
				style="left:${left}px;width:${width}px;top:${lane * LANE_HEIGHT + 4}px;--pt-color:${color}">
			<div class="pt-slot-line pt-slot-head">
				${frappe.utils.icon(TYPE_ICONS[s.slot_type] || "circle", "xs")}
				<b>${s.start}–${s.end}</b>
				${seats}
			</div>
			<div class="pt-slot-people">${
				people.length
					? people.map((p) => `<div>${frappe.utils.escape_html(p)}</div>`).join("")
					: `<span class="pt-free">${free > 0 ? "frei" : ""}</span>`
			}</div>
			<div class="pt-slot-line pt-slot-foot">
				<span class="pt-status-icon" title="${STATUS_LABELS[s.status] || s.status}">${frappe.utils.icon((STATUS_INFO[s.status] || ["circle"])[0], "xs")}</span>
				${facility ? `<span class="pt-tag">${frappe.utils.icon("fence", "xs")} ${frappe.utils.escape_html(facility)}</span>` : ""}
				<span class="pt-slot-meta">${SKILL_LABELS[s.skill_level] || ""}</span>
			</div>
			${fixed ? "" : `<div class="pt-resize"></div>`}
		</div>`;
	}

	span(from, to) {
		const left = ((to_min(from) - this.day_from) / 60) * this.pph;
		const width = Math.max(((to_min(to) - to_min(from)) / 60) * this.pph - 2, 6);
		return [Math.round(left), Math.round(width)];
	}

	zoom(step) {
		if (!step) this.px_per_hour = null;
		else this.px_per_hour = Math.min(Math.max((this.pph || 40) * (step > 0 ? 1.4 : 1 / 1.4), 14), 400);
		this.render();
	}

	// ------------------------------------------------------------ Leiste

	render_side() {
		if (!this.side_open) return this.$side.empty();
		const tab = this.side_tab || (this.data.can_create ? "new" : "riders");
		this.side_tab = tab;
		const q = this.search || "";
		const match = (text) => !q || (text || "").toLowerCase().includes(q);
		const tabs = [
			this.data.can_create && ["new", "Neu"],
			["riders", "Reitschüler"],
			["horses", "Pferde"],
			["facilities", "Plätze"],
		].filter(Boolean);

		let chips = "";
		if (tab === "new") {
			chips = ["Einzelstunde", "Gruppenstunde", "Event"]
				.map(
					(t) => chip("new", t, TYPE_ICONS[t], t, "", "pt-chip-new")
				)
				.join("");
			chips += `<p class="pt-side-hint">In eine Reitlehrer-Zeile zur gewünschten Uhrzeit ziehen.</p>`;
		} else if (tab === "riders") {
			chips = this.data.riders
				.filter((r) => match(r.full_name))
				.map(
					(r) => chip("rider", r.name, "user", r.full_name, SKILL_LABELS[r.skill_level] || r.skill_level)
				)
				.join("");
		} else if (tab === "horses") {
			chips = this.data.horses
				.filter((h) => match(h.horse_name))
				.map(
					(h) =>
						chip("horse", h.name, "chess-knight", h.horse_name, HORSE_STATUS[h.status] || h.status, h.status !== "Active" ? "pt-chip-off" : "")
				)
				.join("");
		} else {
			chips = this.data.facilities
				.filter((f) => match(f.facility_name))
				.map(
					(f) => chip("facility", f.name, "fence", f.facility_name, f.facility_type)
				)
				.join("");
		}
		const has_focus = this.$side.find(".pt-search").is(":focus");
		this.$side.html(`
			<div class="pt-tabs">${tabs
				.map(([k, l]) => `<button class="btn btn-xs pt-tab ${k === tab ? "btn-primary" : "btn-default"}" data-tab="${k}">${l}</button>`)
				.join("")}</div>
			${tab === "new" ? "" : `<input class="form-control input-sm pt-search" placeholder="Suchen…" value="${frappe.utils.escape_html(q)}">`}
			<div class="pt-chips">${chips || `<p class="pt-side-hint">Nichts gefunden.</p>`}</div>
			${tab !== "new" ? `<p class="pt-side-hint">Auf eine Stunde ziehen.</p>` : ""}
		`);
		if (has_focus) {
			const input = this.$side.find(".pt-search")[0];
			input.focus();
			input.setSelectionRange(q.length, q.length);
		}
	}

	// ------------------------------------------------------------ Ziehen

	pointer_down(e) {
		if (e.button !== 0 || !this.data) return;
		const $slot = $(e.target).closest(".pt-slot");
		const $chip = $(e.target).closest(".pt-chip");
		let drag = null;
		if ($slot.length && !$slot.hasClass("pt-fixed")) {
			const slot = this.slot($slot.data("name"));
			const resize = !!$(e.target).closest(".pt-resize").length;
			const rect = $slot[0].getBoundingClientRect();
			drag = {
				kind: resize ? "resize" : "move",
				slot,
				el: $slot[0],
				grab: resize ? 0 : ((e.clientX - rect.left) / this.pph) * 60,
			};
		} else if ($chip.length) {
			drag = { kind: $chip.data("kind"), value: $chip.data("value"), el: $chip[0] };
		}
		if (!drag) return;

		Object.assign(drag, { x: e.clientX, y: e.clientY, active: false, pointer: e.pointerId });
		this.drag = drag;
		const move = (ev) => this.pointer_move(ev);
		const up = (ev) => {
			document.removeEventListener("pointermove", move);
			document.removeEventListener("pointerup", up);
			document.removeEventListener("pointercancel", up);
			this.pointer_up(ev);
		};
		document.addEventListener("pointermove", move);
		document.addEventListener("pointerup", up);
		document.addEventListener("pointercancel", up);
	}

	pointer_move(e) {
		const drag = this.drag;
		if (!drag || e.pointerId !== drag.pointer) return;
		if (!drag.active) {
			if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
			drag.active = true;
			this.start_drag(drag);
		}
		e.preventDefault();
		if (drag.ghost) {
			drag.ghost.style.left = `${e.clientX + 8}px`;
			drag.ghost.style.top = `${e.clientY + 8}px`;
		}
		this.update_target(drag, e);
		this.autoscroll(e);
	}

	start_drag(drag) {
		document.body.classList.add("pt-dragging");
		if (drag.kind === "resize") return;
		const ghost = drag.el.cloneNode(true);
		ghost.classList.add("pt-ghost");
		ghost.style.width = `${drag.el.offsetWidth}px`;
		document.body.appendChild(ghost);
		drag.ghost = ghost;
		if (drag.kind === "move") drag.el.classList.add("pt-moving");
	}

	update_target(drag, e) {
		this.clear_target();
		const under = document.elementFromPoint(e.clientX, e.clientY);
		if (!under) return;

		if (["rider", "horse", "facility"].includes(drag.kind)) {
			const $slot = $(under).closest(".pt-slot");
			if (!$slot.length || $slot.hasClass("pt-fixed")) return (drag.target = null);
			const slot = this.slot($slot.data("name"));
			const problem = this.chip_problem(drag, slot);
			$slot.addClass(problem ? "pt-drop-bad" : "pt-drop-ok");
			drag.target = { slot, problem };
			return;
		}

		let cell = drag.kind === "resize" ? drag.el.parentElement : $(under).closest(".pt-cell")[0];
		if (!cell) return (drag.target = null);
		const instructor = cell.dataset.instructor || null;
		const date = cell.dataset.date;
		let start, end;
		if (drag.kind === "resize") {
			start = drag.slot.start;
			end = from_min(Math.max(this.time_at(cell, e.clientX, 0, 0, true), to_min(start) + SNAP));
		} else {
			const duration = drag.kind === "new" ? this.data.slot_duration : to_min(drag.slot.end) - to_min(drag.slot.start);
			start = from_min(this.time_at(cell, e.clientX, drag.grab || 0, duration));
			end = from_min(to_min(start) + duration);
		}
		const copy = drag.kind === "move" && (e.ctrlKey || e.altKey || e.metaKey);
		const candidate = {
			name: drag.kind === "move" && !copy ? drag.slot.name : null,
			date,
			start,
			end,
			instructor,
			participants: drag.slot && (drag.kind !== "move" || !copy || this.data.copy_participants_default) ? drag.slot.participants : [],
		};
		const problem = this.conflict(candidate, drag.kind === "new" || copy ? null : drag.slot.name);
		const [left, width] = this.span(start, end);
		const preview = document.createElement("div");
		preview.className = `pt-preview ${problem ? "pt-preview-bad" : ""}`;
		preview.style.left = `${left}px`;
		preview.style.width = `${width}px`;
		preview.innerHTML = `<span>${start}–${end}${copy ? " (Kopie)" : ""}</span>${problem ? `<small>${frappe.utils.escape_html(problem)}</small>` : ""}`;
		cell.appendChild(preview);
		drag.target = { cell, date, instructor, start, end, copy, problem };
	}

	clear_target() {
		this.$grid.find(".pt-preview").remove();
		this.$grid.find(".pt-drop-ok, .pt-drop-bad").removeClass("pt-drop-ok pt-drop-bad");
	}

	autoscroll(e) {
		const rect = this.$scroll[0].getBoundingClientRect();
		const edge = 40;
		if (e.clientX > rect.right - edge) this.$scroll[0].scrollLeft += 12;
		else if (e.clientX < rect.left + edge + 100) this.$scroll[0].scrollLeft -= 12;
	}

	pointer_up(e) {
		const drag = this.drag;
		this.drag = null;
		document.body.classList.remove("pt-dragging");
		if (!drag) return;
		drag.ghost?.remove();
		drag.el.classList.remove("pt-moving");
		this.clear_target();
		if (!drag.active) return; // Klick, kein Ziehen

		// Klick nach dem Ziehen nicht als Öffnen werten
		this.suppress_click = true;
		setTimeout(() => (this.suppress_click = false), 50);

		const t = drag.target;
		if (!t) return;
		if (t.problem) {
			frappe.show_alert({ message: t.problem, indicator: "red" });
			return;
		}
		if (drag.kind === "new") return this.create_slot(drag.value, t.cell, to_min(t.start));
		if (drag.kind === "rider") return this.call_slot("add_participant", t.slot, { rider: drag.value });
		if (drag.kind === "horse") return this.call_slot("add_participant", t.slot, { horse: drag.value });
		if (drag.kind === "facility") return this.call_slot("update_slot", t.slot, { changes: { facility: drag.value } });

		const s = drag.slot;
		if (drag.kind === "resize") {
			if (t.end !== s.end) this.call_slot("update_slot", s, { changes: { end_time: t.end } });
			return;
		}
		if (t.copy) {
			const with_participants = this.data.copy_participants_default ? 1 : 0;
			return this.call(
				"duplicate_slot",
				{ name: s.name, slot_date: t.date, start_time: t.start, instructor: t.instructor, with_participants }
			).then((r) => this.replace_slot(null, r.message));
		}
		const unchanged = t.date === s.date && t.start === s.start && (t.instructor || null) === (s.instructor || null);
		if (unchanged) return;
		const changes = { slot_date: t.date, start_time: t.start, end_time: t.end, instructor: t.instructor };
		const go = () => this.call_slot("update_slot", s, { changes });
		if (s.status === "Booked") {
			frappe.confirm("Diese Stunde ist bereits gebucht. Trotzdem verschieben? Die Reitschüler werden nicht automatisch benachrichtigt.", go);
		} else {
			go();
		}
	}

	call_slot(method, slot, args) {
		const params = method === "update_slot" ? { name: slot.name, ...args } : { slot: slot.name, ...args };
		return this.call(method, params).then((r) => this.replace_slot(slot.name, r.message));
	}

	create_slot(slot_type, cell, start_min) {
		return this.call("create_slot", {
			slot_date: cell.dataset.date,
			start_time: from_min(start_min),
			instructor: cell.dataset.instructor || null,
			slot_type,
		}).then((r) => this.replace_slot(null, r.message));
	}

	// Minute (seit Mitternacht) unter dem Zeiger, auf 15 Minuten gerundet und im Tagesbereich
	time_at(cell, client_x, grab_min, duration, raw_end) {
		const rect = cell.getBoundingClientRect();
		let min = this.day_from + ((client_x - rect.left) / this.pph) * 60 - (grab_min || 0);
		min = Math.round(min / SNAP) * SNAP;
		if (raw_end) return Math.min(Math.max(min, this.day_from + SNAP), this.day_to);
		return Math.min(Math.max(min, this.day_from), this.day_to - duration);
	}

	// ------------------------------------------------------------ Konflikte (wie RSLessonSlot.validate)

	conflict(candidate, exclude) {
		const overlapping = this.data.slots.filter(
			(s) =>
				s.name !== exclude &&
				s.date === candidate.date &&
				s.status !== "Cancelled" &&
				to_min(s.start) < to_min(candidate.end) &&
				to_min(s.end) > to_min(candidate.start)
		);
		if (candidate.instructor) {
			const busy = overlapping.find((s) => s.instructor === candidate.instructor);
			if (busy) return `${this.instructors[candidate.instructor].full_name} hat um ${busy.start} schon eine Stunde`;
		}
		for (const p of candidate.participants || []) {
			if (!p.horse) continue;
			const busy = overlapping.find((s) => s.participants.some((o) => o.horse === p.horse));
			if (busy) return `${this.horses[p.horse]?.horse_name || p.horse} ist um ${busy.start} schon eingeplant`;
		}
		return null;
	}

	chip_problem(drag, slot) {
		if (drag.kind === "horse") {
			if (slot.participants.some((p) => p.horse === drag.value)) return "Pferd ist schon in dieser Stunde";
			// Einzelstunde: das neue Pferd ersetzt ein vorhandenes, nur Überschneidungen anderswo zählen
			return this.conflict({ ...slot, instructor: null, participants: [{ horse: drag.value }] }, slot.name);
		}
		if (drag.kind === "rider") {
			if (slot.participants.some((p) => p.rider === drag.value)) return "Reitschüler ist schon in dieser Stunde";
			const riders = slot.participants.filter((p) => p.rider).length;
			if (riders >= (slot.max_participants || 1)) return "Stunde ist voll";
		}
		return null;
	}

	slot(name) {
		return this.data.slots.find((s) => s.name === name);
	}

	// ------------------------------------------------------------ Detailfenster

	open_slot(name) {
		const s = this.slot(name);
		if (!s) return;
		const editable = this.data.can_write && s.status !== "Completed";
		const d = new frappe.ui.Dialog({
			title: `${WEEKDAY_NAMES[moment(s.date).isoWeekday() - 1]}, ${frappe.datetime.str_to_user(s.date)} · ${s.start}–${s.end}`,
			size: "large",
			fields: [
				{ fieldtype: "HTML", fieldname: "status_html" },
				{ fieldtype: "Link", fieldname: "instructor", label: "Reitlehrer", options: "RS Instructor", default: s.instructor },
				{ fieldtype: "Date", fieldname: "slot_date", label: "Datum", default: s.date, reqd: 1 },
				{ fieldtype: "Column Break" },
				{ fieldtype: "Time", fieldname: "start_time", label: "Von", default: `${s.start}:00`, reqd: 1 },
				{ fieldtype: "Time", fieldname: "end_time", label: "Bis", default: `${s.end}:00`, reqd: 1 },
				{ fieldtype: "Column Break" },
				{ fieldtype: "Select", fieldname: "slot_type", label: "Art", options: "Einzelstunde\nGruppenstunde\nEvent", default: s.slot_type },
				{ fieldtype: "Int", fieldname: "max_participants", label: "Max. Teilnehmer", default: s.max_participants },
				{ fieldtype: "Section Break" },
				{ fieldtype: "Link", fieldname: "facility", label: "Reitplatz", options: "RS Facility", default: s.facility },
				{ fieldtype: "Column Break" },
				{ fieldtype: "Select", fieldname: "skill_level", label: "Niveau", options: SKILL_LEVELS.join("\n"), default: s.skill_level },
				{ fieldtype: "Section Break", label: "Teilnehmer" },
				{ fieldtype: "HTML", fieldname: "participants_html" },
			],
			primary_action_label: "Speichern",
			primary_action: (values) => {
				const changes = {};
				const current = {
					instructor: s.instructor || "",
					slot_date: s.date,
					start_time: s.start,
					end_time: s.end,
					slot_type: s.slot_type,
					max_participants: s.max_participants,
					facility: s.facility || "",
					skill_level: s.skill_level || "",
				};
				for (const [k, v] of Object.entries(current)) {
					let nv = values[k] ?? "";
					if (k.endsWith("_time")) nv = String(nv).slice(0, 5);
					if (String(nv) !== String(v ?? "")) changes[k] = nv;
				}
				if (!Object.keys(changes).length) return d.hide();
				this.call_slot("update_slot", s, { changes }).then(() => d.hide());
			},
		});
		if (!editable) {
			d.fields.forEach((f) => f.fieldname && d.set_df_property(f.fieldname, "read_only", 1));
			d.get_primary_btn().hide();
		}

		const render_status = () => {
			const current = this.slot(s.name) || s;
			d.fields_dict.status_html.$wrapper.html(`
				<div class="pt-dialog-status">
					<span class="indicator-pill ${status_color(current.status)}">${STATUS_LABELS[current.status] || current.status}</span>
					<span class="text-muted small">${current.name}</span>
				</div>`);
		};
		const render_participants = () => {
			const current = this.slot(s.name) || s;
			const horse_options = (selected) =>
				`<option value="">– kein Pferd –</option>` +
				this.data.horses
					.map((h) => `<option value="${h.name}" ${h.name === selected ? "selected" : ""}>${frappe.utils.escape_html(h.horse_name)}</option>`)
					.join("");
			const rider_options = (slot) =>
				this.data.riders
					.filter((r) => !slot.participants.some((p) => p.rider === r.name))
					.map((r) => `<option value="${r.name}">${frappe.utils.escape_html(r.full_name)}</option>`)
					.join("");
			const rows = current.participants
				.map(
					(p) => `<div class="pt-part-row" data-row="${p.row}">
						<span class="pt-part-icon">${frappe.utils.icon("user", "sm")}</span>
						${
							p.rider || !editable
								? `<span class="pt-part-name">${frappe.utils.escape_html(this.riders[p.rider]?.full_name || p.rider || "– noch kein Reitschüler –")}</span>`
								: `<select class="form-control input-xs pt-part-rider"><option value="">Reitschüler wählen…</option>${rider_options(current)}</select>`
						}
						<select class="form-control input-xs pt-part-horse" ${editable ? "" : "disabled"}>${horse_options(p.horse)}</select>
						${editable ? `<button class="btn btn-xs btn-default pt-part-remove" title="Entfernen">${frappe.utils.icon("x", "xs")}</button>` : "<span></span>"}
					</div>`
				)
				.join("");
			// weitere Zeile nur, wenn noch Platz ist und keine Zeile ohne Reitschüler offen ist
			const riders = current.participants.filter((p) => p.rider).length;
			const can_add =
				editable &&
				riders < (current.max_participants || 1) &&
				!current.participants.some((p) => !p.rider);
			const add = can_add
				? `<div class="pt-part-add">
						<span class="pt-part-icon">${frappe.utils.icon("user-plus", "sm")}</span>
						<select class="form-control input-xs pt-part-new"><option value="">Reitschüler hinzufügen…</option>${rider_options(current)}</select></div>`
				: "";
			d.fields_dict.participants_html.$wrapper.html(rows + add || `<p class="text-muted">Keine Teilnehmer.</p>`);
		};
		const after = (r) => {
			this.replace_slot(s.name, r.message);
			render_participants();
		};
		d.fields_dict.participants_html.$wrapper
			.on("change", ".pt-part-horse", (e) => {
				const row = $(e.target).closest(".pt-part-row").data("row");
				const p = this.slot(s.name).participants.find((x) => x.row === row);
				this.call("update_participant", { slot: s.name, row, rider: p.rider, horse: e.target.value }).then(after, render_participants);
			})
			.on("change", ".pt-part-rider", (e) => {
				const row = $(e.target).closest(".pt-part-row").data("row");
				const p = this.slot(s.name).participants.find((x) => x.row === row);
				if (e.target.value)
					this.call("update_participant", { slot: s.name, row, rider: e.target.value, horse: p.horse }).then(after, render_participants);
			})
			.on("click", ".pt-part-remove", (e) => {
				const row = $(e.target).closest(".pt-part-row").data("row");
				this.call("remove_participant", { slot: s.name, row }).then(after);
			})
			.on("change", ".pt-part-new", (e) => {
				if (e.target.value) this.call("add_participant", { slot: s.name, rider: e.target.value }).then(after);
			});

		d.add_custom_action("Formular öffnen", () => {
			d.hide();
			frappe.set_route("Form", "RS Lesson Slot", s.name);
		});
		if (editable && ["Open", "Planned"].includes(s.status)) {
			d.add_custom_action("Freigeben", () => this.release_slot(s).then(() => d.hide()));
			d.add_custom_action(
				"Löschen",
				() =>
					frappe.confirm("Diese Stunde löschen?", () =>
						this.call("delete_slot", { name: s.name }).then(() => {
							this.replace_slot(s.name, null);
							d.hide();
						})
					),
				"btn-danger"
			);
		}
		render_status();
		render_participants();
		d.show();
	}

	release_slot(s) {
		const step = (status) =>
			frappe.call({
				method: "riding_school.riding_school.api.slot_generator.set_slot_status",
				args: { slot_name: s.name, status },
			});
		const chain = s.status === "Open" ? step("Planned").then(() => step("Released")) : step("Released");
		this.last_own_change = Date.now();
		return chain.then(() => this.load(this.data.week_start));
	}

	// ------------------------------------------------------------ Woche

	copy_week_dialog() {
		const d = new frappe.ui.Dialog({
			title: "Woche übernehmen",
			fields: [
				{
					fieldtype: "Date",
					fieldname: "source",
					label: "Von Woche (beliebiger Tag)",
					reqd: 1,
					default: frappe.datetime.add_days(this.data.week_start, -7),
				},
				{
					fieldtype: "Check",
					fieldname: "with_participants",
					label: "Reitschüler und Pferde mitkopieren",
					default: this.data.copy_participants_default,
				},
				{
					fieldtype: "HTML",
					options: `<p class="text-muted small">Die Stunden werden in die angezeigte Woche (KW ${moment(this.data.week_start).isoWeek()}) kopiert und sind danach „Geplant“. Stunden, die sich mit vorhandenen überschneiden (gleicher Reitlehrer oder gleiches Pferd), werden übersprungen.</p>`,
				},
			],
			primary_action_label: "Übernehmen",
			primary_action: (v) => {
				d.hide();
				frappe
					.call({
						method: API + "copy_week",
						args: { source_week_start: v.source, target_week_start: this.data.week_start, with_participants: v.with_participants },
						freeze: true,
						freeze_message: "Woche wird übernommen…",
					})
					.then((r) => {
						const { created, skipped } = r.message;
						let msg = `${created} Stunden übernommen.`;
						if (skipped.length) {
							msg += `<br><br>${skipped.length} übersprungen:<ul>${skipped
								.map((x) => `<li>${frappe.datetime.str_to_user(x.date)} ${x.start}: ${frappe.utils.escape_html(strip_html(x.reason))}</li>`)
								.join("")}</ul>`;
						}
						frappe.msgprint({ title: "Woche übernommen", message: msg, indicator: skipped.length ? "orange" : "green" });
						this.load(this.data.week_start);
					});
			},
		});
		d.show();
	}

	release_week() {
		const open = this.data.slots.filter((s) => ["Open", "Planned"].includes(s.status)).length;
		if (!open) return frappe.show_alert({ message: "Alle Stunden dieser Woche sind schon freigegeben.", indicator: "blue" });
		frappe.confirm(`${open} Stunden dieser Woche freigeben? Danach können Reitschüler sie buchen.`, () =>
			frappe.call({ method: API + "release_week", args: { week_start: this.data.week_start } }).then((r) => {
				frappe.show_alert({ message: `${r.message.released} Stunden freigegeben`, indicator: "green" });
				this.load(this.data.week_start);
			})
		);
	}
}

// ---------------------------------------------------------------- Hilfsfunktionen

// Eintrag der Leiste: Symbol, Name links, Zusatz (Niveau, Status, Art) rechts
function chip(kind, value, icon, label, sub, extra_class = "") {
	return `<div class="pt-chip ${extra_class}" data-kind="${kind}" data-value="${frappe.utils.escape_html(value)}">
		${frappe.utils.icon(icon, "sm")}
		<span class="pt-chip-name">${frappe.utils.escape_html(label || value)}</span>
		<span class="pt-chip-sub">${frappe.utils.escape_html(sub || "")}</span>
	</div>`;
}

function to_min(hhmm) {
	const [h, m] = String(hhmm).split(":");
	return +h * 60 + +m;
}

function from_min(min) {
	return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

function fmt_hours(minutes) {
	if (!minutes) return "keine Stunden";
	const h = minutes / 60;
	return `${h.toLocaleString("de-DE", { maximumFractionDigits: 2 })} Std.`;
}

function status_color(status) {
	return { Open: "orange", Planned: "blue", Released: "green", Booked: "purple", Completed: "gray" }[status] || "gray";
}

function strip_html(html) {
	const div = document.createElement("div");
	div.innerHTML = html;
	return div.textContent || "";
}
