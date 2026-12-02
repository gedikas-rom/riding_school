frappe.views.calendar["RS Lesson Slot"] = {
    field_map: {
        start: "start",
        end: "end",
        id: "name",
        title: "title",
        allDay: "allDay",
        color: "color"
    },
    gantt: false,
    get_events_method: "riding_school.riding_school.api.slot_generator.get_calendar_events",
    firstDay: 1,
    // Wird von frappe an FullCalendar durchgereicht
    options: {
        viewDidMount(info) {
            add_slot_generator_button(info.view.calendar);
        }
    }
};

// Button "Slots generieren" in der Kalenderansicht, nur für Rollen mit Zugriff auf den Slot Generator.
// add_inner_button legt einen Button mit gleicher Beschriftung nur einmal an.
function add_slot_generator_button(calendar) {
    if (!frappe.boot.allowed_pages?.includes("slot-generator")) return;
    if (!window.cur_list || cur_list.doctype !== "RS Lesson Slot" || cur_list.view_name !== "Calendar") return;

    cur_list.page.add_inner_button(__("Slots generieren"), () => {
        // Montag der gerade angezeigten Woche vorbelegen
        frappe.route_options = {
            week_start: moment(calendar.getDate()).isoWeekday(1).format("YYYY-MM-DD"),
        };
        frappe.set_route("slot-generator");
    });
}
