import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "@/components/Text";
import { BackButton } from "@/components/ToolScreen";
import { Glass } from "@/components/glass";
import { TAB_BAR_SPACE } from "@/components/GlassTabBar";
import { useAuth } from "@/lib/auth";
import { askOasisAi, oasisAiInfo, type AiMessage } from "@/lib/oasis-ai";
import { colors } from "@/theme";

/** OASIS AI - answers from the signed-in person's own school data. */
export default function OasisAiScreen({ inConsole = false }: { inConsole?: boolean }) {
  const { demo } = useAuth();
  const [msgs, setMsgs] = useState<(AiMessage & { error?: boolean })[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(true);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    if (demo) return;
    oasisAiInfo().then((i) => {
      if (!i) return;
      setSuggestions(i.suggestions);
      setEnabled(i.enabled);
    });
  }, [demo]);

  async function ask(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    const next = [...msgs.filter((m) => !m.error), { role: "user" as const, content: question }];
    setMsgs(next);
    setText("");
    setBusy(true);
    const r = demo ? { error: "OASIS AI isn't available in the demo - sign in to your school to use it." } : await askOasisAi(next.map(({ role, content }) => ({ role, content })));
    setMsgs([...next, r.answer ? { role: "assistant", content: r.answer } : { role: "assistant", content: r.error ?? "Something went wrong.", error: true }]);
    setBusy(false);
  }

  return (
    <SafeAreaView style={{ flex: 1 }} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          ref={scroll}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          contentContainerStyle={{ padding: 20, paddingTop: 8, paddingBottom: 20 }}
          keyboardShouldPersistTaps="handled"
        >
          <BackButton />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 }}>
            <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: colors.oasis500, alignItems: "center", justifyContent: "center" }}>
              <Feather name="zap" size={20} color="#fff" />
            </View>
            <Text style={{ fontSize: 28, fontWeight: "700", letterSpacing: -0.6, color: colors.slate900 }}>OASIS AI</Text>
          </View>
          <Text style={{ fontSize: 14.5, color: colors.slate500, lineHeight: 21, marginBottom: 16 }}>
            {inConsole ? "Ask about every school on OASIS." : "Ask about attendance, students, fees, timetables and events - answered from your own OASIS data."}
          </Text>

          {msgs.length === 0 && (
            <View style={{ gap: 8 }}>
              {!enabled && (
                <Text style={{ fontSize: 13, color: colors.amber700, backgroundColor: colors.amber50, padding: 12, borderRadius: 12, overflow: "hidden" }}>
                  OASIS AI isn&apos;t switched on yet. An OASIS developer needs to add the Claude API key in Vercel.
                </Text>
              )}
              {suggestions.map((s) => (
                <Pressable key={s} onPress={() => ask(s)}>
                  <Glass radius={16} style={{ paddingHorizontal: 14, paddingVertical: 12 }}>
                    <Text style={{ fontSize: 14, color: colors.oasis700, fontWeight: "600" }}>{s}</Text>
                  </Glass>
                </Pressable>
              ))}
            </View>
          )}

          {msgs.map((m, i) => (
            <View key={i} style={{ alignItems: m.role === "user" ? "flex-end" : "flex-start", marginBottom: 10 }}>
              <View
                style={{
                  maxWidth: "88%",
                  borderRadius: 18,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  backgroundColor: m.role === "user" ? colors.oasis500 : m.error ? colors.rose50 : "rgba(255,255,255,0.85)",
                }}
              >
                <Text selectable style={{ fontSize: 15, lineHeight: 21, color: m.role === "user" ? "#fff" : m.error ? colors.rose600 : colors.slate800 }}>
                  {m.content}
                </Text>
              </View>
            </View>
          ))}
          {busy && <Text style={{ fontSize: 13, color: colors.slate500 }}>Looking it up…</Text>}
        </ScrollView>

        <View style={{ paddingHorizontal: 16, paddingBottom: inConsole ? 16 : TAB_BAR_SPACE + 4, paddingTop: 6 }}>
          <Glass radius={24} style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, padding: 6, paddingLeft: 14 }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Ask OASIS AI…"
              placeholderTextColor={colors.slate400}
              multiline
              style={{ flex: 1, fontSize: 16, maxHeight: 110, paddingVertical: 8, color: colors.slate900 }}
            />
            <Pressable
              onPress={() => ask(text)}
              disabled={busy || !text.trim()}
              accessibilityLabel="Send"
              style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.oasis500, alignItems: "center", justifyContent: "center", opacity: busy || !text.trim() ? 0.5 : 1 }}
            >
              <Feather name="arrow-up" size={20} color="#fff" />
            </Pressable>
          </Glass>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
