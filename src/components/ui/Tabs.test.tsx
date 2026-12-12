import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TabPanel, Tabs, type TabsOrientation } from "./Tabs";

type Tab = "account" | "appearance" | "export";
const ITEMS = [
  { value: "account" as const, label: "Account", hint: "Email, password, storage" },
  { value: "appearance" as const, label: "Appearance", hint: "Theme and motion" },
  { value: "export" as const, label: "Export defaults", shortLabel: "Export", hint: "Resolution and frame rate" },
];

function Harness({ orientation }: { orientation: TabsOrientation }) {
  const [tab, setTab] = useState<Tab>("account");
  return (
    <Tabs ariaLabel="Settings sections" orientation={orientation} value={tab} items={ITEMS} onValueChange={setTab}>
      <TabPanel value="account">Account panel</TabPanel>
      <TabPanel value="appearance">Appearance panel</TabPanel>
      <TabPanel value="export">Export panel</TabPanel>
    </Tabs>
  );
}

describe("Tabs", () => {
  it("renders a named tablist with the active tab selected and its panel labelled by it", () => {
    render(<Harness orientation="horizontal" />);
    expect(screen.getByRole("tablist", { name: "Settings sections" })).toHaveAttribute("aria-orientation", "horizontal");
    const account = screen.getByRole("tab", { name: "Account" });
    expect(account).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Account" })).toHaveTextContent("Account panel");
    // horizontal mode shows the short label only
    expect(screen.getByRole("tab", { name: "Export" })).toBeInTheDocument();
  });

  it("vertical: Up/Down arrows move; the label and hint both show", async () => {
    const user = userEvent.setup();
    render(<Harness orientation="vertical" />);
    expect(screen.getByRole("tablist")).toHaveAttribute("aria-orientation", "vertical");
    expect(screen.getByText("Theme and motion")).toBeInTheDocument();

    await user.tab();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("tab", { name: /Appearance/ })).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Appearance panel");

    await user.keyboard("{ArrowRight}"); // wrong axis: ignored
    expect(screen.getByRole("tab", { name: /Appearance/ })).toHaveFocus();
  });

  it("Tab moves from the tablist into the active panel", async () => {
    const user = userEvent.setup();
    render(<Harness orientation="horizontal" />);
    await user.tab();
    await user.tab();
    expect(screen.getByRole("tabpanel")).toHaveFocus();
  });
});
