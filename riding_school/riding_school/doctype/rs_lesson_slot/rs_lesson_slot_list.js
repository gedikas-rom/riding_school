frappe.listview_settings["RS Lesson Slot"] = {
    onload(listview) {
        // Nur in der Kalenderansicht und nur für Rollen, die den Slot Generator öffnen dürfen
        if (listview.view_name !== "Calendar" || !frappe.boot.allowed_pages?.includes("slot-generator")) {
            return;
        }

        listview.page.add_inner_button(__("Slots generieren"), () => {
            // Montag der gerade angezeigten Woche vorbelegen
            const shown = listview.calendar?.fullCalendar?.getDate() || new Date();
            frappe.route_options = {
                week_start: moment(shown).isoWeekday(1).format("YYYY-MM-DD"),
            };
            frappe.set_route("slot-generator");
        });
    },
};
