import { globalShortcut } from 'electron';
import type { BindingRegistrationStatus, InputBindingItem } from '../../shared/types/input';
import { normalizeKeyboardAccelerator } from '../../shared/utils/inputValidation';

export { normalizeKeyboardAccelerator };

export class KeyboardManager {
  private paused = false;
  private currentBindings: InputBindingItem[] = [];
  private triggerHandler: ((binding: InputBindingItem) => void) | null = null;
  private statuses: Record<string, BindingRegistrationStatus> = {};

  public sync(
    keyboardBindings: InputBindingItem[],
    onTrigger: (binding: InputBindingItem) => void
  ): Record<string, BindingRegistrationStatus> {
    this.currentBindings = keyboardBindings.map((b) => ({ ...b }));
    this.triggerHandler = onTrigger;
    return this.applyRegistrations();
  }

  public setPaused(paused: boolean): Record<string, BindingRegistrationStatus> {
    if (this.paused === paused) {
      return this.getStatuses();
    }
    this.paused = paused;
    return this.applyRegistrations();
  }

  public getStatuses(): Record<string, BindingRegistrationStatus> {
    return { ...this.statuses };
  }

  private applyRegistrations(): Record<string, BindingRegistrationStatus> {
    globalShortcut.unregisterAll();
    const nextStatuses: Record<string, BindingRegistrationStatus> = {};

    if (this.paused) {
      for (const binding of this.currentBindings) {
        nextStatuses[binding.id] = {
          bindingId: binding.id,
          registered: true,
        };
      }
      this.statuses = nextStatuses;
      return this.getStatuses();
    }

    for (const binding of this.currentBindings) {
      const accelerator = normalizeKeyboardAccelerator(binding.code);
      try {
        const ok = globalShortcut.register(accelerator, () => {
          if (this.triggerHandler) {
            this.triggerHandler(binding);
          }
        });

        if (ok) {
          nextStatuses[binding.id] = {
            bindingId: binding.id,
            registered: true,
          };
        } else {
          nextStatuses[binding.id] = {
            bindingId: binding.id,
            registered: false,
            error: `Không thể đăng ký phím "${binding.code}". Phím có thể đang được ứng dụng khác hoặc Windows chiếm dụng.`,
          };
        }
      } catch (err) {
        nextStatuses[binding.id] = {
          bindingId: binding.id,
          registered: false,
          error:
            err instanceof Error
              ? `Tổ hợp phím không hợp lệ (${binding.code}): ${err.message}`
              : `Không thể đăng ký phím "${binding.code}".`,
        };
      }
    }

    this.statuses = nextStatuses;
    return this.getStatuses();
  }

  public dispose(): void {
    globalShortcut.unregisterAll();
    this.statuses = {};
  }
}
