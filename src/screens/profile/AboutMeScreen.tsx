import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { showToast } from '../../components/Dialog';
import { Button, Card, Muted, Screen } from '../../components/ui';
import { Field, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { ABOUT_SECTIONS, getAboutMe, saveAboutMe } from '../../services/aboutMe';

/** A short questionnaire every expert and Ask AI reads; update it when life changes (marriage, new job…). */
export function AboutMeScreen() {
  const { bump } = useDatabase();
  const [answers, setAnswers] = useState<Record<string, string>>({});

  useEffect(() => {
    void getAboutMe().then((a) => setAnswers(a.answers));
  }, []);

  const save = async () => {
    await saveAboutMe(answers);
    bump();
    showToast('Saved. Every expert now knows this.');
  };

  return (
    <Screen withNav={false}>
      <StackHeader title="About me" subtitle="Shared with every expert and Ask AI" />
      <Muted className="leading-5">Answer what you like; skip the rest. Change it any time your life changes.</Muted>
      {ABOUT_SECTIONS.map((s) => (
        <Card key={s.title} style={{ gap: 10 }}>
          <Text className="font-inter-semibold text-[15px] text-ng-ink">{s.title}</Text>
          <View className="gap-3">
            {s.questions.map((q) => (
              <Field
                key={q.id}
                label={q.label}
                value={answers[q.id] ?? ''}
                onChangeText={(t) => setAnswers((cur) => ({ ...cur, [q.id]: t }))}
                placeholder={q.hint}
                multiline
              />
            ))}
          </View>
        </Card>
      ))}
      <Button label="Save" className="h-12" onPress={() => void save()} />
    </Screen>
  );
}
