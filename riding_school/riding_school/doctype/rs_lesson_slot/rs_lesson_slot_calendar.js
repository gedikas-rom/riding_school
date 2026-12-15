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
            add_planning_board_button(info.view.calendar);
        }
    }
};

// Button "Plantafel öffnen" in der Kalenderansicht, nur für Rollen mit Zugriff auf die Plantafel.
// add_inner_button legt einen Button mit gleicher Beschriftung nur einmal an.
function add_planning_board_button(calendar) {
    if (!frappe.boot.allowed_pages?.includes("plantafel")) return;
    if (!window.cur_list || cur_list.doctype !== "RS Lesson Slot" || cur_list.view_name !== "Calendar") return;

    cur_list.page.add_inner_button(__("Plantafel öffnen"), () => {
        // Woche des gerade angezeigten Kalenders übernehmen
        frappe.route_options = {
            week_start: moment(calendar.getDate()).isoWeekday(1).format("YYYY-MM-DD"),
        };
        frappe.set_route("plantafel");
    });
}
