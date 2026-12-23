import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { T3ImportDialog } from "./T3Import";
import "../index.css";

it("requires opt-in to history and skips existing and unavailable folders", async () => {
  const submit = vi.fn(async () => {});
  const projects = ["Travel guides", "Flight search", "Website", "Archive"].map((title, i) => ({
    title,
    path: "~/Projects/" + title.toLowerCase().replace(" ", "-"),
    id: String(i),
    available: i !== 3,
    existing: i === 2,
  }));
  await using _screen = await render(
    <T3ImportDialog
      data={{
        projects,
        appearance: { fontSizeCode: 14 },
        shortcuts: [{ key: "ctrl+k", command: "thread.pin" }],
        warnings: [],
      }}
      history={[]}
      close={() => {}}
      submit={submit}
    />,
  );
  const action = page.getByRole("button", { name: "Import selected" });
  await expect.element(action).toBeVisible();

  await page.getByText("Flight search", { exact: true }).click();
  await action.click();
  expect(submit).toHaveBeenCalledWith([projects[0]], false, false, false);
});
