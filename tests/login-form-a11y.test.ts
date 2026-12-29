import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LoginForm } from "@/app/login/login-form";

/* --------------------------------------------------------------------------
   Nombre accesible del campo de clave en /login.

   El defecto medido con Playwright: el botón de visibilidad se renderizaba
   DENTRO del `<label>`, así que el nombre accesible del input pasaba a ser
   "Clave Mostrar clave" y `getByLabel(/clave/i)` resolvía dos elementos. La
   corrección asocia la etiqueta por `htmlFor`/`id` y deja el botón fuera del
   `<label>`, conservando su propio nombre ("Mostrar clave"/"Ocultar clave") y
   `aria-pressed`.

   El archivo tiene tres campos de clave (login, nueva y confirmar) con el
   mismo toggle compartido: el render SSR cubre el paso inicial y la guarda
   estructural cubre los tres campos del archivo.
   -------------------------------------------------------------------------- */

const LOGIN_FORM_PATH = join(process.cwd(), "app", "login", "login-form.tsx");
const LOGIN_FORM_CODE = readFileSync(LOGIN_FORM_PATH, "utf8");

function labelTextFor(markup: string, inputId: string): string | null {
  const match = markup.match(
    new RegExp(`<label[^>]*for="${inputId}"[^>]*>([\\s\\S]*?)</label>`),
  );
  return match ? match[1].replace(/<[^>]+>/g, "").trim() : null;
}

function labelMarkupFor(markup: string, inputId: string): string | null {
  const match = markup.match(
    new RegExp(`<label[^>]*for="${inputId}"[^>]*>([\\s\\S]*?)</label>`),
  );
  return match ? match[1] : null;
}

function inputTagFor(markup: string, inputId: string): string {
  const match = markup.match(new RegExp(`<input[^>]*id="${inputId}"[^>]*>`));
  return match?.[0] ?? "";
}

function toggleButtonFor(markup: string, label: string): string {
  const match = markup.match(
    new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`),
  );
  return match?.[0] ?? "";
}

describe("login: nombre accesible de los campos de clave", () => {
  it("el campo Clave se llama exactamente Clave y el toggle queda fuera del label", () => {
    const markup = renderToStaticMarkup(createElement(LoginForm));

    expect(labelTextFor(markup, "login-password")).toBe("Clave");
    expect(labelMarkupFor(markup, "login-password")).not.toContain("<button");
    expect(labelMarkupFor(markup, "login-password")).not.toContain("Mostrar clave");

    const input = inputTagFor(markup, "login-password");
    expect(input).toContain('type="password"');
    expect(input).toContain('required=""');

    const toggle = toggleButtonFor(markup, "Mostrar clave");
    expect(toggle).toContain('type="button"');
    expect(toggle).toContain('aria-pressed="false"');
  });

  it("los tres campos de clave asocian su etiqueta por id y no anidan el botón en el label", () => {
    const fields = [
      { id: "login-password", text: "Clave" },
      { id: "login-nueva", text: "Nueva clave (8+ caracteres, letra y número)" },
      { id: "login-confirmar", text: "Confirmar nueva clave" },
    ];

    for (const field of fields) {
      const input = LOGIN_FORM_CODE.match(
        new RegExp(`<input[^>]*id="${field.id}"[^>]*>`),
      )?.[0];
      expect(input, `input ${field.id}`).toBeTruthy();
      expect(input, `input ${field.id}`).toContain("type={show");

      const label = LOGIN_FORM_CODE.match(
        new RegExp(
          `<label[^>]*htmlFor="${field.id}"[^>]*>\\s*${field.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*</label>`,
        ),
      )?.[0];
      expect(label, `label ${field.id}`).toBeTruthy();

      for (const block of LOGIN_FORM_CODE.match(/<label\b[\s\S]*?<\/label>/g) ?? []) {
        expect(block).not.toContain("<button");
        expect(block).not.toContain("passwordToggle(");
      }
    }
  });
});
