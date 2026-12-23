const messages = new Map([
  ["test", ["Notifications are working.", "/settings"]],
  ["tasks", ["A chore is due.", "/tasks"]],
  ["calendar", ["You have a calendar reminder.", "/calendar"]],
  ["reminders", ["You have reminders to check.", "/today"]],
]);

self.addEventListener("push", (event) => {
  let kind;

  try {
    kind = event.data?.json()?.kind;
  } catch {
    kind = "reminders";
  }

  if (!messages.has(kind)) kind = "reminders";
  const [body] = messages.get(kind);
  event.waitUntil(
    self.registration.showNotification("Fridgedoor", {
      body,
      icon: "/icons/fridgedoor-192.png",
      tag: "fridgedoor-" + kind,
      data: kind,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const [, path] = messages.get(event.notification.data) ?? messages.get("reminders");
  const destination = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((tabs) => {
      const open = tabs.find((tab) => tab.url === destination);

      return open ? open.focus() : self.clients.openWindow(destination);
    }),
  );
});
