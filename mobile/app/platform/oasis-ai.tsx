import { Backdrop } from "@/components/glass";
import OasisAiScreen from "../(tabs)/modules/oasis-ai";

/** OASIS AI inside the developer console (no tab bar). */
export default function ConsoleOasisAi() {
  return (
    <Backdrop>
      <OasisAiScreen inConsole />
    </Backdrop>
  );
}
