import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  StyleSheet,
} from "react-native";
import { COLORS } from "@/constants/colors";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { useTranslation } from "@/hooks/useTranslation";

// Key for storing MPIN
const MPIN_KEY = "user_mpin";

export default function AuthScreen({ navigation }: { navigation: any }) {
  const { t } = useTranslation();
  const [isMpinSet, setIsMpinSet] = useState(false);
  const [mpin, setMpin] = useState(""); // For setting a new MPIN
  const [enteredMpin, setEnteredMpin] = useState(""); // For verifying MPIN
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);

  useEffect(() => {
    checkBiometricSupport();
    checkMpin();
  }, []);

  // Check whether the device supports biometrics and if a biometric is enrolled.
  const checkBiometricSupport = async () => {
    const compatible = await LocalAuthentication.hasHardwareAsync();
    setBiometricSupported(compatible);

    if (compatible) {
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      setBiometricEnabled(enrolled);
    }
  };

  // Check if an MPIN has already been set.
  const checkMpin = async () => {
    const storedMpin = await SecureStore.getItemAsync(MPIN_KEY);
    if (storedMpin) {
      setIsMpinSet(true);
    }
  };

  // Set a new MPIN
  const handleSetMpin = async () => {
    if (mpin.length < 4) {
      Alert.alert(t("error"), t("pleaseEnter4DigitMpin"));
      return;
    }
    try {
      await SecureStore.setItemAsync(MPIN_KEY, mpin);
      Alert.alert(t("success"), t("mpinSetSuccess"));
      setIsMpinSet(true);
    } catch (error) {
      Alert.alert(t("error"), t("anUnexpectedError"));
    }
  };

  // Verify the MPIN entered by the user
  const handleVerifyMpin = async () => {
    const storedMpin = await SecureStore.getItemAsync(MPIN_KEY);
    if (enteredMpin === storedMpin) {
      // Alert.alert("Success", "MPIN verified!");
      navigation.navigate("Home"); // Replace "Home" with your main screen's route
    } else {
      Alert.alert(t("error"), t("incorrectMpin"));
    }
  };

  // Handle biometric authentication (fingerprint or face)
  const handleBiometricAuth = async () => {
    if (!biometricSupported) {
      Alert.alert(
        t("error"),
        t("biometricNotSupported")
      );
      return;
    }
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: t("biometricLogin"),
      fallbackLabel: t("enterMpin"),
    });
    if (result.success) {
      Alert.alert(t("success"), t("biometricSuccess"));
      navigation.navigate("Home"); // Replace "Home" with your main screen's route
    } else {
      Alert.alert(t("authenticationFailed"), t("tryAgain"));
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{t("login")}</Text>

      {/* If device supports and has biometrics enrolled, show biometric button */}
      {biometricSupported && biometricEnabled && (
        <TouchableOpacity style={styles.button} onPress={handleBiometricAuth}>
          <Text style={styles.buttonText}>{t("biometricLogin")}</Text>
        </TouchableOpacity>
      )}

      {/* MPIN setup/verification flow */}
      {!isMpinSet ? (
        <>
          <Text style={styles.subtitle}>{t("setMpinTitle")}</Text>
          <TextInput
            style={styles.input}
            placeholder={t("enterMpin")}
            secureTextEntry
            keyboardType="numeric"
            value={mpin}
            onChangeText={setMpin}
          />
          <TouchableOpacity style={styles.button} onPress={handleSetMpin}>
            <Text style={styles.buttonText}>{t("setMpinButton")}</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.subtitle}>{t("enterMpin")}</Text>
          <TextInput
            style={styles.input}
            placeholder={t("enterMpin")}
            secureTextEntry
            keyboardType="numeric"
            value={enteredMpin}
            onChangeText={setEnteredMpin}
          />
          <TouchableOpacity style={styles.button} onPress={handleVerifyMpin}>
            <Text style={styles.buttonText}>{t("authVerifyMpin")}</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
    backgroundColor: COLORS.backgroundSecondary,
  },
  title: {
    fontSize: 26,
    marginBottom: 20,
    color: COLORS.textDarkGrey,
  },
  subtitle: {
    fontSize: 20,
    marginVertical: 10,
    color: COLORS.textDarkGrey,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border.primary,
    borderRadius: 5,
    width: "80%",
    padding: 10,
    marginVertical: 10,
    textAlign: "center",
    fontSize: 18,
  },
  button: {
    backgroundColor: COLORS.info,
    padding: 15,
    borderRadius: 5,
    marginTop: 10,
    width: "80%",
    alignItems: "center",
  },
  buttonText: {
    color: COLORS.white,
    fontWeight: "bold",
    fontSize: 16,
  },
});
