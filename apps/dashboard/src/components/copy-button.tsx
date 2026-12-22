import { useState } from 'react';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { copyText, offerToCopy } from '@/lib/copy';

type Props = { text: string; label?: string; variant?: 'outline' | 'ghost' | 'default'; size?: 'sm' | 'default' };

export function CopyButton({ text, label = 'Copy', variant = 'outline', size = 'sm' }: Props) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      onClick={async () => {
        if (!(await copyText(text))) return offerToCopy(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      {copied ? 'Copied' : label}
    </Button>
  );
}
