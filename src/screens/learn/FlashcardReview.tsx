import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button, Muted } from '../../components/ui';
import { Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { getDueFlashcards, reviewFlashcard, type FlashcardRow } from '../../db/learningRepos';

/** Due flashcards one at a time: tap to flip, then "Knew it" (longer gap) or "Again" (tomorrow). */
export function FlashcardReview({ visible, onClose, itemId }: { visible: boolean; onClose: () => void; itemId?: string }) {
  const { db, bump } = useDatabase();
  const [cards, setCards] = useState<FlashcardRow[]>([]);
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [knew, setKnew] = useState(0);

  useEffect(() => {
    if (!visible || !db) return;
    void getDueFlashcards(db, itemId).then((c) => {
      setCards(c);
      setI(0);
      setFlipped(false);
      setKnew(0);
    });
  }, [visible, db, itemId]);

  const card = cards[i];
  const answer = async (ok: boolean) => {
    if (!db || !card) return;
    await reviewFlashcard(db, card, ok);
    if (ok) setKnew((k) => k + 1);
    setFlipped(false);
    setI((n) => n + 1);
    if (i + 1 >= cards.length) bump();
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      {card ? (
        <>
          <Muted className="text-xs">
            Card {i + 1} of {cards.length}
          </Muted>
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Shows the answer"
            onPress={() => setFlipped((f) => !f)}
            className="min-h-[180px] justify-center rounded-3xl border border-ng-line bg-ng-bg p-5"
          >
            <Text className="font-inter-semibold text-[17px] leading-6 text-ng-ink">{card.front}</Text>
            {flipped ? (
              <Text className="mt-4 font-inter text-[15px] leading-[22px] text-ng-emerald">{card.back}</Text>
            ) : (
              <Muted className="mt-4">Tap to show answer</Muted>
            )}
          </Pressable>
          {flipped ? (
            <View className="flex-row gap-2">
              <Button label="Again" variant="subtle" className="h-12 flex-1" onPress={() => void answer(false)} />
              <Button label="Knew it" className="h-12 flex-1" onPress={() => void answer(true)} />
            </View>
          ) : (
            <Button label="Show answer" variant="subtle" className="h-12" onPress={() => setFlipped(true)} />
          )}
        </>
      ) : (
        <View className="items-center gap-2 py-4">
          <Text className="font-display text-xl text-ng-ink">{cards.length ? 'All done' : 'Nothing due'}</Text>
          <Muted className="text-center">{cards.length ? `You knew ${knew} of ${cards.length}. See you next time.` : 'Come back tomorrow.'}</Muted>
          <Button label="Close" className="mt-2 self-stretch" onPress={onClose} />
        </View>
      )}
    </Sheet>
  );
}
