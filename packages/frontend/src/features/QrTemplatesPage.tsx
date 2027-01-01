import { QrTemplateDialog } from "./animals/QrTemplateDialog";
import type { Locale } from "../lib/domain";

export function QrTemplatesPage({
  locale,
  path,
  navigate,
}: {
  locale: Locale;
  path: string;
  navigate: (path: string) => void;
}) {
  const query = path.split("?", 2)[1] ?? "";
  const params = new URLSearchParams(query);
  const returnStatus = params.get("qr_template_checkout");
  const checkoutReturnStatus = returnStatus === "success" || returnStatus === "cancelled"
    ? returnStatus
    : null;
  const checkoutSessionId = checkoutReturnStatus === "success"
    ? params.get("session_id")
    : null;

  return (
    <div className="page-stack">
      <QrTemplateDialog
        open
        onClose={() => navigate("/animals")}
        value="https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv"
        filename="vivarqo-qr-preview.svg"
        details={{
          name: locale === "it" ? "Esemplare dimostrativo" : "Demo animal",
          identifier: "QR-DEMO",
          species: "Boa constrictor",
          morph: "Hypo",
          sex: locale === "it" ? "Maschio" : "Male",
          birthDate: locale === "it" ? "01/01/2022" : "01/01/2022",
        }}
        locale={locale}
        qrVisibility="public"
        returnPath="/qr-templates"
        checkoutSessionId={checkoutSessionId}
        checkoutReturnStatus={checkoutReturnStatus}
        layout="page"
        catalogOnly
        onNavigateToAnimals={() => navigate("/animals")}
      />
    </div>
  );
}
