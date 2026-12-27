'use client';

import { useState, useRef, useEffect, type Dispatch, type SetStateAction } from 'react';
import { format } from 'date-fns';
import { Card, Button, Icon, Input, IconButton, EmptyState } from '@/components/ui';
import { materialIcon } from '@/lib/materialIconAdapter';
import { cn } from '@/lib/cn';

export interface BotMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: Date;
}

interface ChatSimulatorProps {
  onSendMessage: (text: string) => Promise<string[]>;
  onLimpar: () => Promise<void>;
  /** Há mensagens editadas e ainda não salvas: o teste usa só as salvas. */
  temAlteracoes: boolean;
  /** Conversa guardada por quem usa o simulador: sobrevive a fechar o Testar e a trocar de largura. */
  messages?: BotMessage[];
  setMessages?: Dispatch<SetStateAction<BotMessage[]>>;
}

export const ChatSimulator = ({ onSendMessage, onLimpar, temAlteracoes, messages: mensagensDeFora, setMessages: setMensagensDeFora }: ChatSimulatorProps) => {
  const [mensagensLocais, setMensagensLocais] = useState<BotMessage[]>([]);
  const messages = mensagensDeFora ?? mensagensLocais;
  const setMessages = setMensagensDeFora ?? setMensagensLocais;
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const corpoRef = useRef<HTMLDivElement>(null);

  // Rola só a área das mensagens: scrollIntoView rolaria a página inteira até o simulador ao abrir a aba.
  useEffect(() => {
    const corpo = corpoRef.current;
    if (corpo) corpo.scrollTop = corpo.scrollHeight;
  }, [messages, loading]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;

    const userMsg: BotMessage = {
      id: Date.now().toString(),
      sender: 'user',
      text: inputText,
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, userMsg]);
    setInputText('');
    setLoading(true);

    const respostas = await onSendMessage(inputText);
    if (respostas.length) {
      const base = Date.now();
      setMessages(prev => [
        ...prev,
        ...respostas.map((texto, i): BotMessage => ({
          id: `${base}-bot-${i}`,
          sender: 'bot',
          text: texto,
          timestamp: new Date(),
        })),
      ]);
    }
    setLoading(false);
  };

  const handleLimpar = async () => {
    await onLimpar();
    setMessages([]);
  };

  return (
    <Card className="flex h-[600px] max-h-[75dvh] flex-col overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-whatsapp/12 text-whatsapp">
            <Icon name="chat" size={20} />
          </div>
          <div>
            <h3 className="text-lg font-bold text-ink">Teste o robô</h3>
            <p className="text-[13px] font-bold text-success-text">Assistente virtual online</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={handleLimpar}>
          Limpar Conversa
        </Button>
      </div>

      {temAlteracoes && (
        <p className="border-b border-line bg-warning/12 px-4 py-2 text-[13px] font-bold text-ink">
          O teste usa as mensagens salvas. Salve as alterações para testar a versão nova.
        </p>
      )}

      <div ref={corpoRef} className="flex-1 space-y-4 overflow-y-auto p-6">
        {messages.length === 0 && (
          <EmptyState
            icon={materialIcon('terminal')}
            title="Simulador de WhatsApp"
            description='Mande um "Oi" para começar o agendamento.'
          />
        )}
        {messages.map(msg => (
          <div key={msg.id} className={cn('flex', msg.sender === 'user' ? 'justify-end' : 'justify-start')}>
            <div
              className={cn(
                'max-w-[80%] rounded-2xl p-4 text-[15px]',
                msg.sender === 'user'
                  ? 'rounded-tr-none bg-surface-2 text-ink'
                  : 'rounded-tl-none bg-whatsapp/12 text-ink',
              )}
            >
              <p className="whitespace-pre-wrap">{msg.text}</p>
              <p className="mt-2 text-[13px] text-muted">
                {format(msg.timestamp, 'HH:mm')}
              </p>
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-tl-none bg-whatsapp/12 p-4">
              <div className="flex gap-1">
                <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" />
                <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:0.2s]" />
                <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:0.4s]" />
              </div>
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} method="post" className="border-t border-line bg-surface-2 p-4">
        <div className="flex gap-2">
          <Input
            type="text"
            value={inputText}
            onChange={e => setInputText(e.target.value)}
            placeholder="Envie uma mensagem..."
            className="flex-1"
          />
          <IconButton
            type="submit"
            icon={materialIcon('send')}
            label="Enviar mensagem"
            variant="secondary"
          />
        </div>
      </form>
    </Card>
  );
};
