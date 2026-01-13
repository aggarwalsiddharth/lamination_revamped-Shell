import { MaterialIcons } from "@expo/vector-icons"; // Using icons
import { Href, Link, Stack } from "expo-router"; // Import Href
import React, { ComponentProps } from "react"; // Import ComponentProps
import {
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

// Define types for the props
type MenuButtonProps = {
  href: Href; // This prop will be passed directly to Link
  text: string;
  iconName: ComponentProps<typeof MaterialIcons>["name"]; // This ensures iconName is valid
};

// A different button component for this menu
const MenuButton = ({ href, text, iconName }: MenuButtonProps) => (
  <Link href={href} asChild>
    <TouchableOpacity style={styles.gridItem}>
      <MaterialIcons name={iconName} size={48} color="#13293D" />
      <Text style={styles.gridText}>{text}</Text>
    </TouchableOpacity>
  </Link>
);

export default function MoreScreen() {
  return (
    <SafeAreaView style={styles.container}>
      {/* Set the header title for this screen */}
      <Stack.Screen options={{ title: "More Options" }} />

      <View style={styles.gridContainer}>
        <MenuButton
          href="/history" // These routes don't exist yet, but we're planning
          text="Production History"
          iconName="history"
        />
        <MenuButton href="/orders" text="View Orders" iconName="folder-open" />
        <MenuButton href="/stock" text="View Stock" iconName="inventory" />
        <MenuButton
          href="/paper-planning"
          text="Paper Planning"
          iconName="flip"
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f0f2f5",
  },
  gridContainer: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    padding: 8,
  },
  gridItem: {
    width: "50%",
    height: "50%",
    padding: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  gridText: {
    fontSize: 18,
    fontWeight: "600",
    color: "#13293D",
    textAlign: "center",
    marginTop: 15,
  },
});
