import { Ionicons } from "@expo/vector-icons";
import {
  AudioModule,
  RecordingPresets,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";

interface RemarkModalProps {
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
  item: {
    id: number;
    board_category: string;
    thickness: string;
    size: string;
    grade: string;
    remarks?: string;
    remark_audio_url?: string | null;
  } | null;
}

export default function RemarkModal({ visible, onClose, onSaved, item }: RemarkModalProps) {
  const [text, setText] = useState("");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [newRecordingUri, setNewRecordingUri] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);

  // Player for existing audio or newly recorded preview
  const previewUri = newRecordingUri || audioUrl;
  const player = useAudioPlayer(previewUri ? { uri: previewUri } : null);
  const playerStatus = useAudioPlayerStatus(player);

  // Reset state when modal opens with new item
  useEffect(() => {
    if (visible && item) {
      setText(item.remarks || "");
      setAudioUrl(item.remark_audio_url || null);
      setNewRecordingUri(null);
    }
  }, [visible, item]);

  // Request mic permission on mount
  useEffect(() => {
    AudioModule.requestRecordingPermissionsAsync();
  }, []);

  const handleToggleRecord = async () => {
    if (recorderState.isRecording) {
      await recorder.stop();
      setNewRecordingUri(recorder.uri);
    } else {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission Required", "Microphone access is needed to record.");
        return;
      }
      await recorder.prepareToRecordAsync();
      recorder.record();
    }
  };

  const handleTogglePlay = () => {
    if (!previewUri) return;
    if (playerStatus.playing) {
      player.pause();
    } else {
      if (playerStatus.currentTime >= (playerStatus.duration || 0) - 0.05) {
        player.seekTo(0);
      }
      player.play();
    }
  };

  const handleDeleteAudio = () => {
    Alert.alert("Delete Audio", "Remove this voice remark?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          setAudioUrl(null);
          setNewRecordingUri(null);
        },
      },
    ]);
  };

  const handleSave = async () => {
    if (!item) return;
    setIsSaving(true);
    try {
      let finalAudioUrl: string | null = audioUrl;

      // Upload new recording if any
      if (newRecordingUri) {
        const fileName = `${item.id}_${Date.now()}.m4a`;
        const response = await fetch(newRecordingUri);
        const arrayBuffer = await response.arrayBuffer();
        const { error: uploadError } = await supabase.storage
          .from("remark_audios")
          .upload(fileName, arrayBuffer, {
            contentType: "audio/m4a",
            upsert: true,
          });
        if (uploadError) throw uploadError;
        const { data: urlData } = supabase.storage
          .from("remark_audios")
          .getPublicUrl(fileName);
        finalAudioUrl = urlData.publicUrl;
      }

      // If user deleted existing audio (and no new recording), clear the URL
      if (!newRecordingUri && !audioUrl && item.remark_audio_url) {
        finalAudioUrl = null;
        // Optionally delete old file — extract filename from URL
        try {
          const oldFileName = item.remark_audio_url.split("/").pop();
          if (oldFileName) {
            await supabase.storage.from("remark_audios").remove([oldFileName]);
          }
        } catch {
          // Ignore storage cleanup failures — row update is the source of truth
        }
      }

      const { error } = await supabase
        .from("pi_items")
        .update({
          remark: text.trim() || null,
          remark_audio_url: finalAudioUrl,
        })
        .eq("id", item.id);
      if (error) throw error;

      onSaved();
      onClose();
    } catch (e) {
      console.error("Error saving remark:", e);
      Alert.alert("Error", "Failed to save remark");
    } finally {
      setIsSaving(false);
    }
  };

  const formatTime = (s: number) => {
    if (!isFinite(s) || s < 0) s = 0;
    const mm = Math.floor(s / 60);
    const ss = Math.floor(s % 60);
    return `${mm}:${ss.toString().padStart(2, "0")}`;
  };

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={styles.box}>
          <Text style={styles.title}>
            {item ? `${item.board_category} ${item.thickness}mm ${item.size} · ${item.grade}` : ""}
          </Text>

          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="Enter text remark..."
            placeholderTextColor="#94A3B8"
            multiline
          />

          {/* Audio section */}
          <View style={styles.audioSection}>
            <Text style={styles.audioLabel}>Voice Remark</Text>

            {previewUri ? (
              <View style={styles.playerRow}>
                <TouchableOpacity style={styles.playBtn} onPress={handleTogglePlay}>
                  <Ionicons
                    name={playerStatus.playing ? "pause" : "play"}
                    size={20}
                    color="#fff"
                  />
                </TouchableOpacity>
                <View style={styles.playerInfo}>
                  <View style={styles.progressBar}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${
                            playerStatus.duration
                              ? Math.min(100, (playerStatus.currentTime / playerStatus.duration) * 100)
                              : 0
                          }%`,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.timeText}>
                    {formatTime(playerStatus.currentTime || 0)} / {formatTime(playerStatus.duration || 0)}
                  </Text>
                </View>
                <TouchableOpacity style={styles.deleteBtn} onPress={handleDeleteAudio}>
                  <Ionicons name="trash" size={18} color="#EF4444" />
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={styles.noAudioText}>No voice remark</Text>
            )}

            <TouchableOpacity
              style={[styles.recordBtn, recorderState.isRecording && styles.recordBtnActive]}
              onPress={handleToggleRecord}
            >
              <Ionicons
                name={recorderState.isRecording ? "stop-circle" : "mic"}
                size={20}
                color="#fff"
              />
              <Text style={styles.recordBtnText}>
                {recorderState.isRecording
                  ? `Recording... ${formatTime((recorderState.durationMillis || 0) / 1000)}`
                  : previewUri
                  ? "Re-record"
                  : "Record Voice"}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={isSaving}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={isSaving}>
              {isSaving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.saveText}>Save</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", alignItems: "center" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
  box: {
    width: "85%",
    maxWidth: 500,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 20,
    gap: 14,
  },
  title: { fontSize: 14, fontWeight: "800", color: "#0F172A" },
  input: {
    minHeight: 70,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    padding: 12,
    fontSize: 13,
    color: "#1E293B",
    textAlignVertical: "top",
  },
  audioSection: {
    backgroundColor: "#F8FAFC",
    padding: 12,
    borderRadius: 10,
    gap: 10,
  },
  audioLabel: { fontSize: 11, fontWeight: "700", color: "#64748B", textTransform: "uppercase" },
  playerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  playBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#3B82F6",
    alignItems: "center",
    justifyContent: "center",
  },
  playerInfo: { flex: 1, gap: 4 },
  progressBar: { height: 4, backgroundColor: "#E2E8F0", borderRadius: 2, overflow: "hidden" },
  progressFill: { height: "100%", backgroundColor: "#3B82F6" },
  timeText: { fontSize: 10, color: "#64748B", fontWeight: "600" },
  deleteBtn: { padding: 6 },
  noAudioText: { fontSize: 12, color: "#94A3B8", fontStyle: "italic" },
  recordBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#0F172A",
    paddingVertical: 10,
    borderRadius: 10,
  },
  recordBtnActive: { backgroundColor: "#EF4444" },
  recordBtnText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  actions: { flexDirection: "row", gap: 10 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
  },
  cancelText: { color: "#64748B", fontSize: 13, fontWeight: "700" },
  saveBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: "#3B82F6",
    alignItems: "center",
  },
  saveText: { color: "#fff", fontSize: 13, fontWeight: "700" },
});
