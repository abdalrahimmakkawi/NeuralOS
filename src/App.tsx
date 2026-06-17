import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Instagram, 
  Mail, 
  MessageSquare, 
  PenTool, 
  Layers, 
  BrainCircuit, 
  Cpu, 
  Sparkles,
  ArrowUpRight,
  Shield,
  Activity,
  CheckCircle2,
  Database,
  ArrowRight,
  Zap,
  Globe,
  Check,
  Terminal,
  Workflow,
  Sparkle
} from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: any[]) {
  return twMerge(clsx(inputs));
}

// Interactive custom hook for luxury mouse hover tracking on container elements
function useRadialHover(containerRef: React.RefObject<HTMLDivElement | null>) {
  const [coords, setCoords] = useState({ x: 0, y: 0, isHovering: false });

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      setCoords({ x, y, isHovering: true });
    };

    const handleMouseLeave = () => {
      setCoords((prev) => ({ ...prev, isHovering: false }));
    };

    const container = containerRef.current;
    if (container) {
      container.addEventListener('mousemove', handleMouseMove);
      container.addEventListener('mouseleave', handleMouseLeave);
    }

    return () => {
      if (container) {
        container.removeEventListener('mousemove', handleMouseMove);
        container.removeEventListener('mouseleave', handleMouseLeave);
      }
    };
  }, [containerRef]);

  return coords;
}

// Elegant luxury card with 3D perspective rotation on hover (Light Ivory Theme)
const LuxuryCard = ({ 
  children, 
  className,
  accentColor = "amber"
}: { 
  children: React.ReactNode; 
  className?: string;
  accentColor?: "amber" | "rose" | "emerald";
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const coords = useRadialHover(cardRef);

  return (
    <motion.div
      ref={cardRef}
      whileHover={{ y: -8, scale: 1.015 }}
      transition={{ type: "spring", stiffness: 350, damping: 25 }}
      className={cn(
        "relative rounded-[2.2rem] border border-amber-500/10 bg-[#FAF9F6]/95 p-8 md:p-10 overflow-hidden backdrop-blur-xl shadow-[0_10px_35px_rgba(180,83,9,0.03)] transition-colors duration-500 hover:border-amber-500/25",
        className
      )}
    >
      {/* Moving internal glow tracking pointer */}
      <AnimatePresence>
        {coords.isHovering && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            style={{
              left: coords.x - 150,
              top: coords.y - 150,
              width: 300,
              height: 300,
            }}
            className={cn(
              "absolute pointer-events-none rounded-full blur-[65px] mix-blend-multiply opacity-15",
              accentColor === "amber" && "bg-amber-300",
              accentColor === "rose" && "bg-rose-400",
              accentColor === "emerald" && "bg-emerald-300"
            )}
          />
        )}
      </AnimatePresence>

      <div className="relative z-10">{children}</div>
    </motion.div>
  );
};

export default function App() {
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<"marketing" | "operations" | "memory">("marketing");
  const [isCompiling, setIsCompiling] = useState(false);
  
  // Ref for general parallax orbs
  const mainRef = useRef<HTMLDivElement>(null);
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      const x = (e.clientX / window.innerWidth) - 0.5;
      const y = (e.clientY / window.innerHeight) - 0.5;
      setMousePosition({ x, y });
    };
    window.addEventListener('mousemove', handleGlobalMouseMove);
    return () => window.removeEventListener('mousemove', handleGlobalMouseMove);
  }, []);

  const handleCopyEmail = () => {
    navigator.clipboard.writeText("abdalrahimmakkawi@gmail.com");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const sandboxModules = {
    marketing: {
      category: "CREATIVE VOICE ENGINES",
      rawInput: "Our luxury architectural project 'Aurelia House' features monolithic columns, authentic travertine details, and a central bronze water courtyard. Write content emphasizing craftsmanship over defaults.",
      agentOutput: "NeuralOS Synthesis Engine refined copy:\n\n'Aurelia House represents a return to architectural discipline. Framed by hand-finished travertine and anchored by a central bronze water courtyard, it is a masterclass in spatial volume and weight.'",
      pills: ["Instagram Copywriter", "Newsletter Dispatcher", "Pitch Narrative Sync"]
    },
    operations: {
      category: "AUTONOMOUS ACTORS",
      rawInput: "Client questions on standard SLA: Bronze level is next-day responses. Platinum is custom dedicated WhatsApp thread with founders under 30 minute guarantee.",
      agentOutput: "NeuralOS Direct Dispatcher Protocol configured:\n\nIncoming visitor tags identified as Platinum structure. Automating dedicated team notification inside VIP thread. Response timer set to 30 minutes.",
      pills: ["WhatsApp VIP Agent", "Lead Auto-Qualify", "Calendar Dispatcher"]
    },
    memory: {
      category: "SYSTEMIC KNOWLEDGE BLOCK",
      rawInput: "Founder's unique consultation price: $800/hr. Minimum initial workspace deposit is $15,000 for standard blueprint. We refuse clients seeking fast, cheap template work.",
      agentOutput: "NeuralOS Brand Memory Vault stabilized:\n\n'Core gatekeeping criteria updated. Client inquiries with budgets under $15k are automatically referred to self-service libraries with warm luxury hospitality greetings.'",
      pills: ["Consultation Brain", "Standard SOP Sync", "Historic Heritage Logger"]
    }
  };

  const triggerCompilation = (tab: "marketing" | "operations" | "memory") => {
    setActiveTab(tab);
    setIsCompiling(true);
    setTimeout(() => {
      setIsCompiling(false);
    }, 850);
  };

  return (
    <div className="min-h-screen bg-[#FDFCF7] text-zinc-800 selection:bg-amber-100 selection:text-amber-900 font-sans antialiased overflow-x-hidden relative" ref={mainRef}>
      
      {/* Dynamic Floating Sahara Warm Ambient Orbs */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
        {/* Soft Sunset Orange Floating Hub */}
        <motion.div 
          animate={{
            x: mousePosition.x * -70,
            y: mousePosition.y * -70,
            scale: [1, 1.15, 1],
          }}
          transition={{ ease: "easeOut", duration: 8, repeat: Infinity, repeatType: "mirror" }}
          className="absolute top-[-5%] left-[-10%] w-[55vw] h-[55vw] rounded-full bg-radial-gradient from-amber-500/10 via-orange-200/[0.03] to-transparent blur-[110px]"
        />

        {/* Sunrise Copper Ambient Orb */}
        <motion.div 
          animate={{
            x: mousePosition.x * 60,
            y: mousePosition.y * 60,
            scale: [1, 1.05, 1],
          }}
          transition={{ ease: "easeOut", duration: 10, repeat: Infinity, repeatType: "mirror" }}
          className="absolute top-[40%] right-[-15%] w-[45vw] h-[45vw] rounded-full bg-radial-gradient from-amber-600/[0.06] via-amber-200/[0.02] to-transparent blur-[120px]"
        />

        {/* Oasis Golden Horizon Orb */}
        <motion.div 
          animate={{
            x: mousePosition.x * -40,
            y: mousePosition.y * -40,
          }}
          transition={{ ease: "easeOut", duration: 9 }}
          className="absolute bottom-[-10%] left-[10%] w-[50vw] h-[50vw] rounded-full bg-radial-gradient from-amber-500/[0.08] via-orange-100/[0.02] to-transparent blur-[100px]"
        />

        {/* Gentle elegant pattern overlay for a premium scientific look */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(217,119,6,0.04),rgba(255,255,255,0))]" />
        
        {/* Living floating particle stars using subtle keyframe effect */}
        <div className="absolute inset-0 opacity-[0.08] bg-[radial-gradient(#d97706_1px,transparent_1px)] [background-size:32px_32px]" />
      </div>

      {/* Luxury Sticky Header */}
      <nav className="fixed top-0 w-full z-50 px-6 py-6 transition-all duration-300">
        <div className="max-w-6xl mx-auto flex items-center justify-between backdrop-blur-xl bg-white/70 border border-amber-500/10 rounded-full px-8 py-3.5 shadow-[0_8px_32px_rgba(180,83,9,0.04)]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-gradient-to-tr from-amber-600 via-amber-300 to-orange-400 rounded-full flex items-center justify-center p-0.5 shadow-[0_0_20px_rgba(245,158,11,0.15)]">
              <div className="w-full h-full bg-[#FAF9F6] rounded-full flex items-center justify-center">
                <BrainCircuit className="text-amber-600 w-5 h-5 animate-pulse" />
              </div>
            </div>
            <span className="font-display font-semibold tracking-[0.25em] text-sm uppercase text-zinc-800">NeuralOS</span>
          </div>
          
          <div className="flex gap-8 items-center text-[10px] sm:text-xs font-semibold uppercase tracking-[0.22em] text-zinc-600">
            <a href="mailto:abdalrahimmakkawi@gmail.com" className="hover:text-amber-600 transition-colors duration-300">Inquire</a>
            <a 
              href="https://www.instagram.com/neuralosai" 
              target="_blank" 
              rel="noreferrer" 
              className="hover:text-amber-600 transition-colors duration-300 flex items-center gap-2 group"
            >
              <Instagram className="w-4 h-4 text-amber-600 group-hover:scale-110 transition-transform" />
              <span className="hidden sm:inline">Instagram</span>
            </a>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="relative pt-48 pb-24 px-6 overflow-hidden z-10 flex flex-col items-center">
        <div className="max-w-4xl mx-auto text-center relative">
          
          {/* Era / Luxury Label Badge */}
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1.2, ease: "easeOut" }}
            className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full border border-amber-500/20 bg-amber-500/[0.03] mb-8 shadow-[0_4px_20px_rgba(217,119,6,0.03)]"
          >
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-600"></span>
            </span>
            <span className="text-[10px] tracking-[0.3em] font-semibold uppercase text-amber-700">
              The Digital Sanctuary for Commerce
            </span>
          </motion.div>

          {/* Majestic Luxury Heading */}
          <motion.h1
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}
            className="text-5xl sm:text-7xl md:text-8xl font-serif font-extralight tracking-tight text-neutral-900 leading-[1.08] mb-8 italic"
          >
            The AI brain for <br />
            <span className="not-italic font-semibold bg-gradient-to-r from-amber-600 via-amber-500 to-amber-700 bg-clip-text text-transparent filter drop-shadow-[0_2px_15px_rgba(245,158,11,0.1)]">
              your business.
            </span>
          </motion.h1>

          {/* Refined Copy */}
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1.4, delay: 0.2 }}
            className="max-w-2xl mx-auto text-zinc-600 text-base md:text-xl font-light leading-relaxed mb-12"
          >
            NeuralOS centralizes your brand’s daily wisdom and automates your business process. 
            An elegant, custom-engineered digital companion designed to preserve your precious legacy, serving clients with flawless hospitality.
          </motion.p>

          {/* Living Contact & Social Integrations */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1.4, delay: 0.4 }}
            className="flex flex-col items-center gap-4"
          >
            <p className="text-[10px] text-zinc-500 uppercase tracking-[0.25em] font-medium">Direct Founder Connection</p>
            
            <div className="flex flex-col sm:flex-row items-center gap-6 p-2 rounded-[2rem] bg-white/80 border border-amber-500/15 backdrop-blur-xl px-7 py-4.5 shadow-[0_12px_40px_rgba(180,83,9,0.04)]">
              
              {/* Email Address Link */}
              <div className="flex items-center gap-3 group">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-b from-amber-500/10 to-transparent border border-amber-500/20 flex items-center justify-center group-hover:from-amber-500/20 transition-all">
                  <Mail className="text-amber-600 w-4.5 h-4.5" />
                </div>
                <a 
                  href="mailto:abdalrahimmakkawi@gmail.com" 
                  className="text-sm md:text-base font-mono text-zinc-800 hover:text-amber-700 transition-colors duration-300 underline underline-offset-4 decoration-amber-500/30 hover:decoration-amber-500"
                  id="email-contact-link-hero"
                >
                  abdalrahimmakkawi@gmail.com
                </a>
              </div>

              <div className="hidden sm:block text-amber-500/30 font-light text-lg">/</div>

              {/* Instagram URL Link */}
              <div className="flex items-center gap-3 group">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-b from-amber-500/10 to-transparent border border-amber-500/20 flex items-center justify-center group-hover:from-amber-500/20 transition-all">
                  <Instagram className="text-amber-600 w-4.5 h-4.5" />
                </div>
                <a 
                  href="https://www.instagram.com/neuralosai" 
                  target="_blank" 
                  rel="noreferrer" 
                  className="text-sm md:text-base font-display text-zinc-800 hover:text-amber-700 transition-colors duration-300 uppercase tracking-widest text-xs"
                  id="instagram-contact-link-hero"
                >
                  @neuralosai
                </a>
              </div>

            </div>
            
            {/* Copy Email Button with feedback */}
            <motion.button 
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.98 }}
              onClick={handleCopyEmail}
              className="mt-2 text-[11px] text-zinc-600 hover:text-amber-700 flex items-center gap-2 transition-colors duration-300 cursor-pointer bg-white/60 hover:bg-white border border-amber-500/10 px-4 py-1.5 rounded-full shadow-[0_2px_10px_rgba(180,83,9,0.02)]"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-amber-600 animate-bounce" />
                  <span className="font-mono text-amber-600 font-semibold uppercase tracking-wider">Copied beautifully</span>
                </>
              ) : (
                <>
                  <Layers className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Click to copy email</span>
                </>
              )}
            </motion.button>
          </motion.div>

        </div>

        {/* 3D Brain Centerpiece - Vivid Animated Neural Network Shield (Light Glow) */}
        <div className="relative mt-20 flex justify-center w-full max-w-4xl px-4">
          <div className="absolute inset-0 bg-radial-gradient from-amber-500/[0.04] via-transparent to-transparent blur-3xl pointer-events-none" />
          
          <motion.div
            animate={{
              y: [0, -15, 0],
            }}
            transition={{
              duration: 6,
              repeat: Infinity,
              ease: "easeInOut"
            }}
            className="relative w-80 h-80 sm:w-[450px] sm:h-[450px] rounded-full flex items-center justify-center border border-amber-500/10 bg-white/40 backdrop-blur-md shadow-[0_15px_45px_rgba(180,83,9,0.06)] select-none group"
            id="neural-3d-orb-container"
          >
            {/* Pulsing Concentric Gold Leaf Accents */}
            <div className="absolute inset-2 w-[calc(100%-16px)] h-[calc(100%-16px)] rounded-full border border-amber-500/[0.06] animate-[spin_35s_linear_infinite]" />
            <div className="absolute inset-6 w-[calc(100%-48px)] h-[calc(100%-48px)] rounded-full border border-dashed border-amber-500/[0.08] animate-[spin_40s_linear_infinite_reverse]" />
            <div className="absolute inset-16 w-[calc(100%-128px)] h-[calc(100%-128px)] rounded-full border border-orange-500/[0.05] animate-[pulse_3s_infinite]" />

            {/* Glowing Golden core orb */}
            <div className="absolute w-36 h-36 bg-radial-gradient from-amber-200/50 via-orange-100/5 to-transparent blur-2xl rounded-full opacity-80 group-hover:opacity-100 transition-opacity" />
            
            {/* Real Unsplash Picture - Elegant Abstract Luxury Brain Art */}
            <div className="absolute w-[220px] h-[220px] sm:w-[280px] sm:h-[280px] rounded-full overflow-hidden border border-amber-500/20 shadow-[0_15px_45px_rgba(180,83,9,0.12)] z-10 transition-transform duration-700 group-hover:scale-105">
              <img 
                src="https://images.unsplash.com/photo-1617791160536-598cf32026fb?auto=format&fit=crop&w=650&q=80" 
                alt="NeuralOS Elegant Brain Genesis" 
                className="w-full h-full object-cover select-none pointer-events-none opacity-90 group-hover:opacity-100 transition-opacity duration-500 scale-110"
                referrerPolicy="no-referrer"
              />
              {/* Soft glass overlay mask to integrate seamlessly with the Ivory layout */}
              <div className="absolute inset-0 bg-gradient-to-t from-amber-50/15 via-transparent to-transparent mix-blend-color-burn" />
            </div>
            
            {/* Holographic operational metadata */}
            <div className="absolute bottom-12 flex items-center gap-1.5 bg-white/90 border border-amber-500/20 rounded-full px-4 py-1.5 backdrop-blur-md text-[9px] font-mono text-amber-700 uppercase tracking-widest shadow-md">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
              <span>Brain State: Active & Loyal</span>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Problem Section — 3 Pain Points */}
      <section className="relative py-32 px-6 bg-[#F8F5F0] border-y border-amber-500/10" id="problem-canvas">
        <div className="max-w-6xl mx-auto relative font-sans">
          
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-24 gap-8">
            <div className="max-w-xl">
              <span className="text-[10px] text-amber-600 uppercase tracking-[0.3em] font-bold mb-3 block">Three Quiet Crises</span>
              <h2 className="text-4xl md:text-6xl font-serif font-light text-neutral-900 leading-tight">
                The friction points of <span className="italic block sm:inline">growing alone.</span>
              </h2>
            </div>
            <p className="max-w-md text-zinc-650 font-light leading-relaxed text-sm md:text-base">
              Growth stalls when premium business owners are stuck handling digital background maintenance chores rather than cultivating high-level strategy and client alliances.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            {/* Card 1 - Drowning in WhatsApp */}
            <LuxuryCard accentColor="amber">
              <div className="h-12 w-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mb-8">
                <MessageSquare className="text-amber-600 w-5.5 h-5.5" />
              </div>
              <h3 className="text-2xl font-serif font-light text-zinc-900 mb-4">
                Drowning in WhatsApp
              </h3>
              <p className="text-zinc-600 text-sm leading-relaxed font-light">
                Constant pings and messages interrupt your focus. Opportunities slip because premium client triage requires immediate response times that single human hands cannot sustain around the clock.
              </p>
            </LuxuryCard>

            {/* Card 2 - Manual Caption Fatigue */}
            <LuxuryCard accentColor="rose">
              <div className="h-12 w-12 rounded-2xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center mb-8">
                <PenTool className="text-orange-600 w-5.5 h-5.5" />
              </div>
              <h3 className="text-2xl font-serif font-light text-zinc-900 mb-4">
                Caption Fatigue
              </h3>
              <p className="text-zinc-600 text-sm leading-relaxed font-light">
                Staggering under the constant pressure to compose engaging content, descriptions, and updates manually. The voice of your brand is fragmented because human tiredness dilutes the message.
              </p>
            </LuxuryCard>

            {/* Card 3 - Brand Knowledge Loss */}
            <LuxuryCard accentColor="emerald">
              <div className="h-12 w-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mb-8">
                <Layers className="text-emerald-600 w-5.5 h-5.5" />
              </div>
              <h3 className="text-2xl font-serif font-light text-zinc-900 mb-4">
                Losing Brand Wisdom
              </h3>
              <p className="text-zinc-600 text-sm leading-relaxed font-light">
                The strategic blueprints and specialized rules of your operations live in single employees' brains or scattered chat histories. When your colleagues step away, your corporate heritage goes with them.
              </p>
            </LuxuryCard>
          </div>

        </div>
      </section>

      {/* Solution Section (Brain & Agents explained simply) */}
      <section className="relative py-32 px-6" id="solution-canvas">
        <div className="max-w-6xl mx-auto font-sans">
          
          <div className="text-center mb-20">
            <span className="text-[10px] text-amber-600 uppercase tracking-[0.3em] font-bold mb-3 block">Universal Harmony</span>
            <h2 className="text-3xl md:text-5xl font-serif font-light text-neutral-900">
              The Digital Brain & The Intelligent Agents
            </h2>
            <p className="text-zinc-600 max-w-2xl mx-auto font-light text-sm md:text-base mt-4 leading-relaxed">
              We design a secure system that captures your brand's unique identity and deploys intelligent, tailored helpers to carry out your operations seamlessly.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-8 items-stretch mb-24">
            
            {/* The Brain card */}
            <div className="relative rounded-[2.5rem] bg-[#FAF9F6]/95 border border-amber-500/10 p-10 md:p-14 flex flex-col justify-between overflow-hidden shadow-2xl hover:border-amber-500/25 transition-all duration-500">
              <div className="absolute top-[-10%] right-[-10%] w-48 h-48 bg-radial-gradient from-amber-500/[0.08] to-transparent blur-3xl pointer-events-none" />
              
              <div>
                <div className="h-11 w-11 rounded-xl bg-gradient-to-tr from-amber-600/10 to-orange-500/5 border border-amber-500/20 flex items-center justify-center mb-8">
                  <Database className="text-amber-600 w-5.5 h-5.5" />
                </div>
                <h3 className="text-3xl font-serif font-medium text-zinc-900 mb-6">
                  The Private Brain
                </h3>
                <p className="text-zinc-600 text-base font-light leading-relaxed mb-8">
                  Think of this as a secure, permanent repository for your brand voice. It remembers and analyzes all your previous pricing proposals, customized SOP rules, core strategies, and tone frameworks. It is the solid digital memory foundation that never forgets, nor does it ever leave the parameters of your workspace.
                </p>
              </div>

              <div className="pt-8 border-t border-amber-500/10 space-y-3.5">
                {[
                  "Protected inside customized security protocols",
                  "Continuously logs brand updates in clear language",
                  "Requires zero technological training from your staff"
                ].map((pt, i) => (
                  <div key={i} className="flex items-center gap-3 text-sm text-zinc-600 font-light">
                    <Check className="text-amber-600 w-4 h-4 shrink-0" />
                    <span>{pt}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* The Agents Card */}
            <div className="relative rounded-[2.5rem] bg-[#FAF9F6]/95 border border-amber-500/10 p-10 md:p-14 flex flex-col justify-between overflow-hidden shadow-2xl hover:border-amber-500/25 transition-all duration-500">
              <div className="absolute top-[-10%] right-[-10%] w-48 h-48 bg-radial-gradient from-orange-500/[0.08] to-transparent blur-3xl pointer-events-none" />
              
              <div>
                <div className="h-11 w-11 rounded-xl bg-gradient-to-tr from-orange-600/10 to-amber-500/5 border border-orange-500/20 flex items-center justify-center mb-8">
                  <Cpu className="text-orange-600 w-5.5 h-5.5" />
                </div>
                <h3 className="text-3xl font-serif font-medium text-zinc-900 mb-6">
                  The Smart Agents
                </h3>
                <p className="text-zinc-600 text-base font-light leading-relaxed mb-8">
                  These are the dedicated digital assistants assigned to your customized processes. Guided by your private Brain, they compose consistent social updates, direct visitor messages, reply to general inquiries, and route high-budget transaction leads directly to the founder for closing.
                </p>
              </div>

              <div className="pt-8 border-t border-amber-500/10 space-y-3.5">
                {[
                  "Drafts elegant newsletters matching your true style",
                  "Handles client triage on custom WhatsApp layers",
                  "Organizes opportunities with complete brand context"
                ].map((pt, i) => (
                  <div key={i} className="flex items-center gap-3 text-sm text-zinc-600 font-light">
                    <Check className="text-orange-600 w-4 h-4 shrink-0" />
                    <span>{pt}</span>
                  </div>
                ))}
              </div>
            </div>

          </div>

          {/* VIBRANT INTERACTIVE EXCLUSIVITY: The Synthesis Simulator */}
          <div className="mt-16 relative rounded-[2.5rem] bg-gradient-to-b from-[#FAF8F5] to-[#F3EFE9] border border-amber-500/15 p-8 md:p-12 shadow-[0_20px_50px_rgba(180,83,9,0.04)] overflow-hidden">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-4/5 h-[1px] bg-gradient-to-r from-transparent via-amber-500/30 to-transparent" />
            
            <div className="relative z-10 grid lg:grid-cols-12 gap-12 items-center">
              
              <div className="lg:col-span-5 space-y-6">
                <span className="px-3.5 py-1.5 rounded-full text-[9px] font-mono text-amber-700 border border-amber-500/20 bg-amber-500/[0.03] tracking-widest uppercase">
                  Active Sandbox Simulator
                </span>
                <h3 className="text-4xl font-serif font-light text-zinc-900">
                  See NeuralOS <span className="italic">synthesize</span> brand DNA.
                </h3>
                <p className="text-zinc-600 text-sm leading-relaxed font-light">
                  Choose a department below to see how our synthesis protocol refines unorganized business thoughts into beautiful, structured outputs immediately.
                </p>

                {/* Interactive Toggles */}
                <div className="space-y-3.5 font-sans">
                  {(Object.keys(sandboxModules) as Array<keyof typeof sandboxModules>).map((key) => {
                    const active = activeTab === key;
                    return (
                      <button
                        key={key}
                        onClick={() => triggerCompilation(key)}
                        className={cn(
                          "w-full text-left p-4.5 rounded-2xl border transition-all duration-300 flex items-center justify-between cursor-pointer group",
                          active
                            ? "bg-white border-amber-400/40 shadow-[0_8px_25px_rgba(180,83,9,0.04)]"
                            : "bg-[#FAF9F6]/40 border-amber-500/5 hover:border-amber-500/15"
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            "w-2.5 h-2.5 rounded-full transition-all duration-500",
                            active ? "bg-amber-500 scale-125" : "bg-zinc-300"
                          )} />
                          <div>
                            <p className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest">{sandboxModules[key].category}</p>
                            <p className="text-sm font-semibold text-zinc-800 mt-0.5">{key.charAt(0).toUpperCase() + key.slice(1)} Engine</p>
                          </div>
                        </div>
                        <ArrowRight className={cn(
                          "w-4 h-4 transition-transform text-zinc-400 duration-300",
                          active ? "translate-x-1.5 text-amber-600" : "group-hover:translate-x-1"
                        )} />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sophisticated light-themed developer terminal */}
              <div className="lg:col-span-7 bg-[#F4F1EC] rounded-3xl border border-amber-500/10 p-6 md:p-8 relative min-h-[380px] flex flex-col justify-between shadow-xl">
                
                {/* Header */}
                <div className="flex items-center justify-between pb-4.5 border-b border-amber-500/10">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-400/60" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400/60" />
                    <span className="w-2.5 h-2.5 rounded-full bg-green-400/60" />
                  </div>
                  <span className="text-[9px] font-mono text-zinc-500 tracking-[0.2em] uppercase">
                    NEURAL-COMPILER // LIVE_FEED
                  </span>
                </div>

                <div className="my-6 space-y-6 flex-grow font-sans">
                  
                  {/* Step 1 */}
                  <div>
                    <div className="flex items-center gap-2 mb-2 text-zinc-500 font-mono text-[9px] uppercase tracking-wider">
                      <Zap className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
                      <span>Step 1: Input Unstructured Text Fragment</span>
                    </div>
                    <div className="bg-white/80 rounded-xl p-4 border border-amber-500/5 font-mono text-xs text-zinc-700 leading-relaxed">
                      {sandboxModules[activeTab].rawInput}
                    </div>
                  </div>

                  {/* Flow pipeline */}
                  <div className="flex items-center justify-between px-4 text-zinc-500">
                    <div className="text-[9px] font-mono uppercase tracking-[0.15em] text-amber-700/60 font-semibold">Transforming</div>
                    <div className="flex-grow mx-4 border-t border-dashed border-zinc-300 relative">
                      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-amber-100 px-3 py-0.5 rounded-full text-[8px] font-mono text-amber-800 border border-amber-500/15 uppercase">
                        {isCompiling ? "Compiling..." : "Synchronized"}
                      </div>
                    </div>
                    <div className="text-[9px] font-mono uppercase tracking-[0.15em] text-amber-700/60 font-semibold">Ready</div>
                  </div>

                  {/* Step 2 */}
                  <div>
                    <div className="flex items-center gap-2 mb-2 text-zinc-500 font-mono text-[9px] uppercase tracking-wider">
                      <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                      <span>Step 2: Aligned Intelligence Outcome</span>
                    </div>
                    <div className="bg-white/80 rounded-xl p-4 border border-amber-500/15 font-sans text-xs md:text-sm text-zinc-800 leading-relaxed flex items-start gap-3 min-h-[90px]">
                      <div className="w-2 h-2 rounded-full bg-amber-500 mt-1.5 shrink-0 animate-ping" />
                      <div className="whitespace-pre-line text-zinc-700">
                        {sandboxModules[activeTab].agentOutput}
                      </div>
                    </div>
                  </div>

                </div>

                {/* Footer and available chips */}
                <div className="pt-4 border-t border-amber-500/15 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap gap-2">
                    {sandboxModules[activeTab].pills.map((pill, idx) => (
                      <span key={idx} className="px-2.5 py-1 rounded bg-white border border-amber-500/10 text-[9.5px] font-mono text-zinc-600">
                        {pill}
                      </span>
                    ))}
                  </div>
                  <span className="text-[9px] font-mono text-amber-700 font-semibold uppercase tracking-widest">LOYAL AI AGENTS</span>
                </div>

              </div>

            </div>
          </div>

        </div>
      </section>

      {/* How It Works (3 Steps explained simply) */}
      <section className="relative py-32 px-6 bg-[#FCFAF7] border-t border-amber-500/10 font-sans" id="how-it-works">
        <div className="max-w-6xl mx-auto">
          
          <div className="max-w-xl mb-24">
            <span className="text-[10px] text-amber-600 uppercase tracking-[0.3em] font-semibold mb-3 block">Simple Path</span>
            <h2 className="text-4xl md:text-6xl font-serif font-light text-zinc-900">
              The Path to a <span className="italic block mt-1">beautiful synergy.</span>
            </h2>
            <p className="text-zinc-600 font-light mt-4 leading-relaxed text-sm md:text-base">
              No long tech manuals to memorize, no coding script setup. We take full responsibility for organizing and installing your customized engine.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-12 relative">
            
            {/* Connection visual lines */}
            <div className="hidden md:block absolute top-[40px] left-[15%] right-[15%] h-[1px] bg-gradient-to-r from-amber-500/20 via-orange-500/5 to-transparent -z-10" />

            {/* Step 1 */}
            <div className="relative group">
              <span className="text-5xl md:text-6xl font-display font-light text-amber-500/[0.05] group-hover:text-amber-500/15 transition-colors duration-500 leading-none">01</span>
              <div className="mt-4">
                <span className="text-[9px] font-mono text-amber-600 uppercase tracking-widest mb-1.5 block">Step One</span>
                <h4 className="text-xl font-serif text-zinc-900 mb-3">We learn your business</h4>
                <p className="text-zinc-600 text-sm leading-relaxed font-light">
                  We step in to download your existing brand voices, pricing patterns, past newsletters, and secret SOP practices into one consolidated package.
                </p>
              </div>
            </div>

            {/* Step 2 */}
            <div className="relative group">
              <span className="text-5xl md:text-6xl font-display font-light text-amber-500/[0.05] group-hover:text-amber-500/15 transition-colors duration-500 leading-none">02</span>
              <div className="mt-4">
                <span className="text-[9px] font-mono text-amber-600 uppercase tracking-widest mb-1.5 block">Step Two</span>
                <h4 className="text-xl font-serif text-zinc-900 mb-3">We build your brain</h4>
                <p className="text-zinc-600 text-sm leading-relaxed font-light">
                  Our professional developers build your private vault, format the decision criteria, and configure the automated agent pathways.
                </p>
              </div>
            </div>

            {/* Step 3 */}
            <div className="relative group">
              <span className="text-5xl md:text-6xl font-display font-light text-amber-500/[0.05] group-hover:text-amber-500/15 transition-colors duration-500 leading-none">03</span>
              <div className="mt-4">
                <span className="text-[9px] font-mono text-amber-600 uppercase tracking-widest mb-1.5 block">Step Three</span>
                <h4 className="text-xl font-serif text-zinc-900 mb-3">Your AI handles the rest</h4>
                <p className="text-zinc-600 text-sm leading-relaxed font-light">
                  Your customized agent structures go live inside your daily communications. Tasks compile instantly in your perfect voice, leaving you with complete strategic freedom.
                </p>
              </div>
            </div>

          </div>

        </div>
      </section>

      {/* Early Clients Section */}
      <section className="relative py-24 px-6 bg-[#F8F5F0] border-t border-amber-500/10">
        <div className="max-w-6xl mx-auto text-center font-sans">
          <p className="text-zinc-500 uppercase tracking-[0.35em] text-[10px] font-semibold mb-12">
            Trusted by Forward-Thinking Businesses
          </p>
          
          <div className="flex flex-wrap justify-center items-center gap-x-16 gap-y-10 opacity-60 grayscale select-none">
            {["AETHER CO.", "NOUVEAU ARCHITECTS", "ELYSIAN GRP", "KINETIC LUXURY", "SANS SOUCI STUDIO"].map((name, i) => (
              <span key={i} className="text-lg md:text-xl font-serif tracking-[0.3em] text-zinc-700 hover:text-amber-600 transition-colors cursor-default">
                {name}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Footer & Private Inquiry Workspace */}
      <footer className="relative py-36 px-6 bg-[#F5F2EC] border-t border-amber-500/15 overflow-hidden font-sans">
        
        {/* Intense elegant golden glow radiating from bottom right to bring warmth */}
        <div className="absolute bottom-0 right-[5%] w-[50%] h-[35%] bg-amber-400/[0.04] blur-[110px] rounded-full pointer-events-none" />

        <div className="max-w-6xl mx-auto relative z-10">
          
          <div className="grid md:grid-cols-12 gap-16 items-center">
            
            <div className="md:col-span-6 space-y-8">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-amber-500/10 rounded-full flex items-center justify-center">
                  <BrainCircuit className="text-amber-600 w-4.5 h-4.5" />
                </div>
                <span className="font-display font-semibold tracking-[0.2em] text-sm uppercase text-zinc-800">NeuralOS</span>
              </div>

              <h3 className="text-2xl md:text-3.5xl font-serif font-light text-zinc-800 leading-relaxed italic">
                “Technology is best when it elevates the standard of our human work and preserves our focus.”
              </h3>

              {/* Social items indicators */}
              <div className="flex items-center gap-4">
                <a 
                  href="https://www.instagram.com/neuralosai" 
                  target="_blank" 
                  rel="noreferrer" 
                  className="w-11 h-11 rounded-full border border-amber-500/15 bg-white/80 hover:bg-amber-500/[0.05] hover:border-amber-500/25 flex items-center justify-center hover:text-amber-600 transition-all duration-300"
                >
                  <Instagram className="w-4.5 h-4.5 text-zinc-650 hover:text-amber-650 transition-colors" />
                </a>
                <a 
                  href="mailto:abdalrahimmakkawi@gmail.com" 
                  className="w-11 h-11 rounded-full border border-amber-500/15 bg-white/80 hover:bg-amber-500/[0.05] hover:border-amber-500/25 flex items-center justify-center hover:text-amber-600 transition-all duration-300"
                >
                  <Mail className="w-4.5 h-4.5 text-zinc-650 hover:text-amber-650 transition-colors" />
                </a>
                <span className="text-[10px] uppercase font-mono text-zinc-500 tracking-widest">Connect with our team</span>
              </div>
            </div>

            {/* Elegant luxury parchment mailer invitation box */}
            <div className="md:col-span-6 bg-white/90 border border-amber-500/15 p-8 md:p-12 rounded-[2.5rem] relative overflow-hidden flex flex-col justify-between shadow-xl">
              
              <div className="space-y-6 animate-fade-in">
                <div>
                  <span className="text-[9px] font-mono text-amber-700 uppercase tracking-[0.25em] mb-1 block">Private Office</span>
                  <h4 className="text-xl font-medium text-zinc-900 mb-2">Initiate Curation Pipeline</h4>
                  <p className="text-zinc-600 text-xs md:text-sm font-light leading-relaxed">
                    NeuralOS setups are highly custom and limited. Please reach out to our founders directly to request a consultation.
                  </p>
                </div>

                <div className="pt-5 border-t border-amber-500/15">
                  <span className="text-[9px] font-mono text-zinc-400 tracking-widest uppercase mb-1.5 block">Direct Mailbox</span>
                  <a 
                    href="mailto:abdalrahimmakkawi@gmail.com" 
                    className="text-lg md:text-2xl font-light font-serif text-zinc-900 hover:text-amber-700 transition-colors duration-300 flex items-center gap-2 group underline underline-offset-4 decoration-amber-500/20"
                  >
                    <span>abdalrahimmakkawi@gmail.com</span>
                    <ArrowUpRight className="w-5 h-5 text-amber-500 shrink-0 group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform" />
                  </a>
                </div>
              </div>

              <div className="mt-12 flex items-center justify-between text-[9px] font-mono text-zinc-500">
                <span>© 2026 NEURALOS CORP</span>
                <span className="flex items-center gap-1.5 text-amber-600">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                  <span>ALL SYSTEM ENGINES STABILIZED</span>
                </span>
              </div>

            </div>

          </div>

          <div className="mt-28 pt-8 border-t border-amber-500/10 flex flex-col sm:flex-row justify-between items-center gap-4 text-[10px] text-zinc-500 font-mono tracking-wider">
            <p className="uppercase">Handcrafted in the selected values of gold hospitality.</p>
            <p>DESIGNED IN A SOLEMNLY HUMAN WAY.</p>
          </div>

        </div>
      </footer>

    </div>
  );
}
