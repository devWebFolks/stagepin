import { useState, type ReactNode } from 'react';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { copyText, offerToCopy } from '@/lib/copy';

type Props = { text: string; label?: string; variant?: 'outline' | 'ghost' | 'default'; size?: 'sm' | 'default' | 'lg'; icon?: ReactNode; className?: string };

export function CopyButton({ text, label = 'Copy', variant = 'outline', size = 'sm', icon = <CopyIcon data-icon="inline-start" />, className }: Props) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      onClick={async () => {
        if (!(await copyText(text))) return offerToCopy(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <CheckIcon data-icon="inline-start" /> : icon}
      {copied ? 'Copied' : label}
    </Button>
  );
}
