import { XClose } from "@untitledui/icons";
import * as Dialog from "@radix-ui/react-dialog";
import { title as helpTitle, html as helpHtml } from "../help.md";

interface HelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function HelpDialog({ open, onOpenChange }: HelpDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="help-overlay" />
        <Dialog.Content className="help-content wizard-content">
          <Dialog.Title className="sr-only">{helpTitle}</Dialog.Title>
          <div className="wizard-main">
            <div className="wizard-close-row">
              <Dialog.Close asChild>
                <button type="button" className="icon-btn" title="Close">
                  <XClose size={16} />
                </button>
              </Dialog.Close>
            </div>
            <h3 className="wizard-title wizard-title-pinned">{helpTitle}</h3>
            <div
              className="help-body"
              dangerouslySetInnerHTML={{ __html: helpHtml }}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
