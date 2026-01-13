import { Stack } from "expo-router";
import React from "react";

export default function RootLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: {
          backgroundColor: "#0F172A", // Slate 900
        },
        headerTintColor: "#fff",
        headerTitleStyle: {
          fontWeight: "700",
          fontSize: 18,
        },
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen name="index" options={{ title: "Production Dashboard" }} />
      <Stack.Screen
        name="production/[piNumber]"
        options={{ title: "Order Production" }}
      />
      <Stack.Screen name="history" options={{ title: "History" }} />
      <Stack.Screen name="stock" options={{ title: "Inventory" }} />
      <Stack.Screen
        name="paper-planning"
        options={{ title: "Paper Planning" }}
      />
      <Stack.Screen name="more" options={{ title: "Menu" }} />
    </Stack>
  );
}
