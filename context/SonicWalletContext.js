// context/SonicWalletContext.js

import { createContext, useContext, useState, useEffect } from "react";
import { sonicAuth } from "../utils/sonic/auth-client";
import { sonicERC4337 } from "../utils/sonic/erc4337";

const SonicWalletContext = createContext();

export function SonicWalletProvider({ children }) {
  /* ---------------------------------------------------------
     GLOBAL STATES
  --------------------------------------------------------- */
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const [userInfo, setUserInfo] = useState(null);       // { username, address, hasPassword }
  const [smartAccount, setSmartAccount] = useState(null);
  const [hasProfile, setHasProfile] = useState(false);

  /* ---------------------------
     AUTH MODAL
  ---------------------------- */
  const [showAuthModal, setShowAuthModal] = useState(false);

  /* ---------------------------
     PROFILE CREATION MODAL
  ---------------------------- */
  const [showProfileModal, setShowProfileModal] = useState(false);

  /* ---------------------------------------------------------
     AUTO LOGIN (on browser load)
  --------------------------------------------------------- */
  useEffect(() => {
    (async () => {
      const session = await sonicAuth.autoLogin();
      if (session.success) {
        setIsAuthenticated(true);
        setUserInfo({
          address: session.address,
          username: session.username,
          hasPassword: session.hasPassword
        });

        await refreshSmartAccountAndProfile(session.address, session.username);
      }
      setIsLoading(false);
    })();
  }, []);

  /* ---------------------------------------------------------
     REGISTER
  --------------------------------------------------------- */
  const register = async (username, password) => {
    setIsLoading(true);
    try {
      const result = await sonicAuth.register(username, password);

      if (!result.success) {
        return { success: false, error: "Registration failed" };
      }

      setIsAuthenticated(true);
      setUserInfo({
        username,
        address: result.address,
        hasPassword: true
      });

      setSmartAccount(null);
      setHasProfile(false);

      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    } finally {
      setIsLoading(false);
    }
  };

  /* ---------------------------------------------------------
     LOGIN
  --------------------------------------------------------- */
  const login = async (username, password) => {
    setIsLoading(true);
    try {
      const result = await sonicAuth.login(username, password);

      if (!result.success) {
        return { success: false, error: result.error || "Invalid login" };
      }

      setIsAuthenticated(true);
      setUserInfo({
        username,
        address: result.address,
        hasPassword: true
      });

      await refreshSmartAccountAndProfile(result.address, username);

      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    } finally {
      setIsLoading(false);
    }
  };

  /* ---------------------------------------------------------
     REFRESH SMART ACCOUNT + PROFILE INFO
  --------------------------------------------------------- */
  const refreshSmartAccountAndProfile = async (ownerAddress, username) => {
    if (!ownerAddress || !username) return;

    try {
      // Use getAccountInfo which requires both ownerAddress AND username
      const accountInfo = await sonicERC4337.getAccountInfo(ownerAddress, username);
      const predictedSA = accountInfo.address;
      setSmartAccount(predictedSA);

      // Check profile onchain
      const resp = await fetch("/api/profile/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ walletAddress: predictedSA })
      });

      const json = await resp.json();
      setHasProfile(json.exists);
    } catch (error) {
      console.error("Error refreshing smart account:", error);
      setSmartAccount(null);
      setHasProfile(false);
    }
  };

  /* ---------------------------------------------------------
     CHECK PROFILE EXISTS
  --------------------------------------------------------- */
  const checkProfileExists = async () => {
    if (!userInfo?.address || !userInfo?.username) return false;

    try {
      // Use getAccountInfo which requires both ownerAddress AND username
      const accountInfo = await sonicERC4337.getAccountInfo(
        userInfo.address,
        userInfo.username
      );
      const predictedSA = accountInfo.address;

      const resp = await fetch("/api/profile/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ walletAddress: predictedSA })
      });

      const json = await resp.json();
      return json.exists;
    } catch (error) {
      console.error("Error checking profile:", error);
      return false;
    }
  };

  /* ---------------------------------------------------------
     GASLESS PROFILE CREATION
  --------------------------------------------------------- */
  const createProfileGasless = async (data) => {
    const resp = await fetch("/api/profile/create-gasless", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });

    return resp.json();
  };

  /* ---------------------------------------------------------
     LOGOUT
  --------------------------------------------------------- */
  const logout = () => {
    sonicAuth.logout();
    setIsAuthenticated(false);
    setUserInfo(null);
    setSmartAccount(null);
    setHasProfile(false);
    setShowProfileModal(false);
  };

  /* ---------------------------------------------------------
     OPEN/CLOSE MODALS
  --------------------------------------------------------- */
  const openAuthModal = () => setShowAuthModal(true);
  const closeAuthModal = () => setShowAuthModal(false);

  const openProfileModal = () => setShowProfileModal(true);
  const closeProfileModal = () => setShowProfileModal(false);

  /* ---------------------------------------------------------
     AUTO OPEN PROFILE CREATION (Option C)
  --------------------------------------------------------- */
  useEffect(() => {
    if (isAuthenticated && userInfo?.address && !hasProfile) {
      // Delay for hydration safety
      setTimeout(() => {
        setShowProfileModal(true);
      }, 400);
    }
  }, [isAuthenticated, userInfo, hasProfile]);

  /* ---------------------------------------------------------
     REFRESH WHEN USERINFO CHANGES
  --------------------------------------------------------- */
  useEffect(() => {
    if (isAuthenticated && userInfo?.address && userInfo?.username) {
      refreshSmartAccountAndProfile(userInfo.address, userInfo.username);
    }
  }, [userInfo?.address, userInfo?.username, isAuthenticated]);

  /* ---------------------------------------------------------
     CONTEXT VALUE
  --------------------------------------------------------- */
  return (
    <SonicWalletContext.Provider
      value={{
        isLoading,
        isAuthenticated,
        userInfo,
        smartAccount,
        hasProfile,

        register,
        login,
        logout,

        checkProfileExists,
        refreshSmartAccountAndProfile,
        createProfileGasless,

        showAuthModal,
        openAuthModal,
        closeAuthModal,

        showProfileModal,
        openProfileModal,
        closeProfileModal
      }}
    >
      {children}
    </SonicWalletContext.Provider>
  );
}

export const useSonicWallet = () => useContext(SonicWalletContext);