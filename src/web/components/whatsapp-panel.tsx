import { useState } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink } from './icons';
import { WhatsAppSetup, whatsappSetupHeading, type WhatsAppSetupStep } from './whatsapp-setup';
import { Button, DialogDescription, DialogTitle, Field, Input, Notice } from './ui';
import { Checkbox } from './check-controls';
import type { ChannelPanel, ChannelPanelProps } from './channel-panel';

const whatsappSteps = [
  'Before you begin',
  'Choose the numbers',
  'Verify your business app',
  'Set up message delivery',
];

function ExternalLinkText({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className="channel-external-link" href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <ExternalLink size={16} />
    </a>
  );
}

function ChannelSetupStep({
  step,
  fields,
  onField,
  policy,
  onPolicy,
}: {
  step: number;
  fields: Record<string, string>;
  onField(name: string, value: string): void;
  policy: boolean;
  onPolicy(value: boolean): void;
}) {
  const field = (name: string) => ({
    value: fields[name] ?? '',
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => onField(name, event.target.value),
  });
  if (step === 0)
    return (
      <>
        <p>
          Use a business bot number with Meta’s WhatsApp Cloud API. This does not connect your
          personal WhatsApp inbox.
        </p>
        <ul className="channel-requirements">
          <li>A Meta app with WhatsApp enabled</li>
          <li>A business sender number and its credentials</li>
          <li>A public HTTPS callback for messages</li>
        </ul>
        <p>
          Replies are available for 24 hours after your message. Delayed proactive messages are not
          supported.
        </p>
        <label className="channel-policy">
          <Checkbox checked={policy} required onCheckedChange={onPolicy} />
          <span>
            I have checked that my use is allowed under the{' '}
            <ExternalLinkText href="https://www.whatsapp.com/legal/business-solution-terms">
              current WhatsApp terms
            </ExternalLinkText>
            .
          </span>
        </label>
      </>
    );
  if (step === 1)
    return (
      <>
        <Field
          label="Business phone number ID"
          hint="Find the sender ID in Meta’s WhatsApp API setup. This is not the phone number itself."
        >
          <Input
            inputMode="numeric"
            pattern="[0-9]+"
            required
            autoFocus
            {...field('phoneNumberId')}
          />
        </Field>
        <Field
          label="Your WhatsApp number"
          hint="International digits without +. Only messages from this number are accepted."
        >
          <Input
            inputMode="tel"
            pattern="[0-9]{7,15}"
            placeholder="351910000000"
            required
            {...field('allowedNumber')}
          />
        </Field>
      </>
    );
  if (step === 2)
    return (
      <>
        <p>Copy these from your Meta app. They stay outside chat and are encrypted when saved.</p>
        <Field label="Business access token">
          <Input type="password" autoComplete="off" required autoFocus {...field('accessToken')} />
        </Field>
        <Field label="Meta app secret">
          <Input type="password" autoComplete="off" required {...field('appSecret')} />
        </Field>
      </>
    );
  return (
    <>
      <p>
        Use these same callback settings in Meta, then subscribe the app to messages. Expose only
        this route; keep the rest of Nod private.
      </p>
      <Field
        label="Public HTTPS callback"
        hint="You can leave this blank and finish delivery setup later."
      >
        <Input
          type="url"
          pattern="https://.*"
          placeholder="https://your-domain.example/api/webhooks/whatsapp"
          autoFocus
          {...field('webhookUrl')}
        />
      </Field>
      <Field
        label="Webhook verification token"
        hint="Choose 16–256 letters, digits, underscores or hyphens. Use the same token in Meta; it will not be shown again."
      >
        <Input
          type="password"
          autoComplete="off"
          minLength={16}
          maxLength={256}
          pattern="[A-Za-z0-9_-]{16,256}"
          required
          {...field('verifyToken')}
        />
      </Field>
    </>
  );
}

function Setup(props: ChannelPanelProps) {
  const [cloud, setCloud] = useState(props.updating);
  const [step, setStep] = useState(0);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [policy, setPolicy] = useState(false);
  const [whatsappStep, setWhatsappStep] = useState<WhatsAppSetupStep>('start');
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (props.busy || !props.ready) return;
    if (step < whatsappSteps.length - 1) {
      setStep((value) => value + 1);
      return;
    }
    const result = await props.save({
      accessToken: fields.accessToken?.trim(),
      appSecret: fields.appSecret?.trim(),
      phoneNumberId: fields.phoneNumberId?.trim(),
      allowedNumber: fields.allowedNumber?.trim(),
      verifyToken: fields.verifyToken?.trim(),
      webhookUrl: fields.webhookUrl?.trim() || undefined,
      policyConfirmed: policy,
    });
    if (result.ok) props.close();
  }
  if (!cloud)
    return (
      <>
        <DialogTitle className="channel-wizard-title">
          <img src="/logos/whatsapp.svg" alt="" width={24} height={24} />
          {whatsappSetupHeading[whatsappStep].title}
        </DialogTitle>
        <DialogDescription>{whatsappSetupHeading[whatsappStep].description}</DialogDescription>
        <WhatsAppSetup
          setup={props.setup}
          busy={props.busy}
          ready={props.ready}
          error={props.error}
          onSave={async (input) => (await props.save(input)).ok}
          onRefresh={props.load}
          onDisconnect={props.setup?.managed ? undefined : props.disconnect}
          onCloud={() => {
            setFields({});
            setPolicy(false);
            setStep(0);
            setCloud(true);
          }}
          onDone={props.close}
          onPhone={props.setup?.managed ? undefined : props.pairingLink}
          onStep={setWhatsappStep}
          lastMessageAt={props.lastMessageAt}
        />
      </>
    );
  return (
    <>
      <div className="channel-wizard-heading">
        <img src="/logos/whatsapp.svg" alt="" width={24} height={24} />
        <span>WhatsApp</span>
        <small>
          Step {step + 1} of {whatsappSteps.length}
        </small>
      </div>
      <DialogTitle>{whatsappSteps[step]}</DialogTitle>
      <DialogDescription>
        {step === 0
          ? 'Connect in a few small steps. Nod checks your credentials before saving.'
          : 'Credentials stay in this secure form, outside the conversation.'}
      </DialogDescription>
      {props.error && <Notice>{props.error}</Notice>}
      <form onSubmit={(event) => void submit(event)}>
        <div className="channel-wizard-step" key={`whatsapp:${step}`}>
          <ChannelSetupStep
            step={step}
            fields={fields}
            onField={(name, value) => setFields((current) => ({ ...current, [name]: value }))}
            policy={policy}
            onPolicy={setPolicy}
          />
        </div>
        <div className="channel-wizard-actions">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={props.busy}
            onClick={() => (step ? setStep((value) => value - 1) : props.close())}
          >
            {step ? <ArrowLeft size={16} /> : null}
            {step ? 'Back' : 'Cancel'}
          </Button>
          <Button type="submit" disabled={props.busy}>
            {props.busy
              ? 'Verifying…'
              : step === whatsappSteps.length - 1
                ? 'Verify and save'
                : 'Continue'}
            {!props.busy && step < whatsappSteps.length - 1 && <ArrowRight size={16} />}
          </Button>
        </div>
      </form>
    </>
  );
}

function Manage(props: ChannelPanelProps) {
  return (
    <div className="dialog-actions app-manage-actions">
      <Button variant="outline" disabled={props.busy} onClick={props.update}>
        Update connection
      </Button>
    </div>
  );
}

export const whatsappPanel: ChannelPanel = { Setup, Manage };
