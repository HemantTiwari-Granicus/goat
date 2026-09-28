import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";

import type { FieldDef } from "@root/components/Field";
import Form, { useForm } from "@root/components/Form";

const fields: FieldDef[] = [{ name: "required", label: "Required", type: "text", required: true }];

function DeferredFocusForm() {
	const controller = useForm();
	return <><Form {...controller} fields={fields} title="Deferred focus" /><button type="button" onClick={() => void controller.methods.submitForm()}>Submit</button></>;
}

describe("MOS-1910 supplemental unmount-before-RAF control", () => {
	it("does not throw or focus a detached target when the scheduled focus runs after unmount", async () => {
		const frames: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
			frames.push(callback);
			return frames.length;
		});
		const user = userEvent.setup();
		const rendered = render(<DeferredFocusForm />);
		const submit = screen.getByRole("button", { name: "Submit" });

		await user.click(submit);
		expect(frames.length).toBeGreaterThan(0);
		const detachedTarget = screen.getByRole("textbox", { name: /Required/ });
		rendered.unmount();

		expect(() => act(() => frames.forEach((callback) => callback(0)))).not.toThrow();
		expect(detachedTarget.isConnected).toBe(false);
		expect(document.activeElement).not.toBe(detachedTarget);
	});
});
