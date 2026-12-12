import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Button } from "./Button";
import { Segmented } from "./Segmented";
import { Tooltip } from "./Tooltip";

describe("Tooltip", () => {
  it("works without a provider (falls back to its own)", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip label="Has recording">
        <span aria-label="Has recording">mic</span>
      </Tooltip>,
    );
    await user.hover(screen.getByText("mic"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Has recording");
  });

  it("wraps a disabled button so the tooltip still has a focusable, hoverable trigger", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip label="Finish the previous step first">
        <Button disabled>Export</Button>
      </Tooltip>,
    );
    const button = screen.getByRole("button", { name: "Export" });
    expect(button).toBeDisabled();
    const wrapper = button.parentElement!;
    expect(wrapper.tagName).toBe("SPAN");
    expect(wrapper).toHaveClass("tooltip-wrap");

    await user.tab();
    expect(wrapper).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Finish the previous step first");
  });

  it("wraps components that cannot take trigger props (e.g. Segmented)", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip label="No recording uploaded">
        <Segmented ariaLabel="Audio" value="a" onChange={() => {}} options={[{ value: "a", label: "Generated" }]} />
      </Tooltip>,
    );
    const group = screen.getByRole("radiogroup", { name: "Audio" });
    expect(group.parentElement).toHaveClass("tooltip-wrap");
    await user.hover(group);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("No recording uploaded");
  });
});
