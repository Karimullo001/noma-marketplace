import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { TelegramLaunchScreen } from "@/components/shared/telegram-launch-screen";

it("uses the shared NOMA logo reveal and keeps loading status accessible", () => {
  const html = renderToStaticMarkup(createElement(TelegramLaunchScreen, { label: "Kirilmoqda" }));
  expect(html).toContain("noma-telegram-launch");
  expect(html).toContain("noma-launch-lockup");
  expect(html).toContain('role="status"');
  expect(html).toContain('class="sr-only"');
  expect(html).toContain("Kirilmoqda");
  expect(html).not.toContain("Muvaffaqiyatli!");
});
