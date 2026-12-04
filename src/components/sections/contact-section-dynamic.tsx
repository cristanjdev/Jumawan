"use client";

import { Link } from "react-router-dom";
import { useState } from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle,
  Facebook,
  Github,
  Linkedin,
  Mail,
  MapPin,
  Phone,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MessengerChat, MessengerIcon } from "@/components/ui/messenger-chat";
import { useContactStore } from "@/stores/useContactStore";
import { cn } from "@/lib/utils";

interface FormData {
  name: string;
  email: string;
  subject: string;
  message: string;
}

interface FormErrors {
  name?: string;
  email?: string;
  subject?: string;
  message?: string;
}

const CONTACT_EMAIL = "cristanjade14@gmail.com";
const CONTACT_PHONE = "0961-711-0582";
const CONTACT_PHONE_HREF = "tel:+639617110582";
const CONTACT_LOCATION = "Opol, Misamis Oriental, PH";

const SOCIAL_LINKS = [
  { icon: Github, label: "GitHub", href: "https://github.com/cristanjdev" },
  { icon: Linkedin, label: "LinkedIn", href: "https://www.linkedin.com/in/cristan-jade-jumawan-45b27b39b" },
  { icon: Facebook, label: "Facebook", href: "https://www.facebook.com/cristanjade14" },
];

export function ContactSection() {
  const [formData, setFormData] = useState<FormData>({
    name: "",
    email: "",
    subject: "",
    message: "",
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [messengerOpen, setMessengerOpen] = useState(false);

  const { isSubmitting, submitStatus, submitMessage, resetStatus } = useContactStore();

  const validateForm = (): boolean => {
    const newErrors: FormErrors = {};

    if (!formData.name.trim()) {
      newErrors.name = "Name is required";
    } else if (formData.name.trim().length < 2) {
      newErrors.name = "Name must be at least 2 characters";
    }

    if (!formData.email.trim()) {
      newErrors.email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = "Please enter a valid email address";
    }

    if (!formData.subject.trim()) {
      newErrors.subject = "Subject is required";
    } else if (formData.subject.trim().length < 5) {
      newErrors.subject = "Subject must be at least 5 characters";
    }

    if (!formData.message.trim()) {
      newErrors.message = "Message is required";
    } else if (formData.message.trim().length < 10) {
      newErrors.message = "Message must be at least 10 characters";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleInputChange = (field: keyof FormData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    const success = await submitMessage({
      name: formData.name.trim(),
      email: formData.email.trim(),
      subject: formData.subject.trim(),
      message: formData.message.trim(),
    });

    if (success) {
      setFormData({
        name: "",
        email: "",
        subject: "",
        message: "",
      });
    }

    window.setTimeout(() => resetStatus(), 5000);
  };

  const inputBase =
    "h-11 rounded-[10px] border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] text-sm text-foreground placeholder:text-muted-foreground/75 transition-[border-color,box-shadow] focus-visible:border-primary/60 focus-visible:ring-[3px] focus-visible:ring-primary/15 focus-visible:ring-offset-0";

  return (
    <section
      id="contact"
      className="relative flex items-center justify-center overflow-hidden border-none py-14 outline-none sm:py-20 lg:min-h-[88svh] lg:py-24"
    >
      <div className="container relative z-10 mx-auto px-4 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
            {/* Left Column: Editorial Intro + Open Direct Contact */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7 }}
              viewport={{ once: true }}
              className="text-center lg:col-span-5 lg:pt-2 lg:text-left"
            >
              <h2 className="whitespace-nowrap text-[clamp(1.3rem,5.9vw,2.25rem)] font-bold tracking-tight text-cyan-500 dark:text-cyan-400 lg:whitespace-normal lg:text-[2.75rem] lg:leading-[1.12]">
                Let's Start a Conversation
              </h2>

              <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base lg:mx-0 lg:mt-4">
                Have a project in mind, a role to discuss, or just want to say hi? Reach out directly or send a quick
                note here.
              </p>

              {/* Desktop Direct Contact Rows (plain containerless icons, values only) */}
              <div className="mt-8 hidden space-y-4 lg:block">
                <a href={`mailto:${CONTACT_EMAIL}`} className="group flex min-w-0 items-center gap-3.5">
                  <Mail className="size-[18px] shrink-0 text-primary transition-transform group-hover:scale-110" aria-hidden="true" />
                  <span className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary">
                    {CONTACT_EMAIL}
                  </span>
                </a>

                <a href={CONTACT_PHONE_HREF} className="group flex items-center gap-3.5">
                  <Phone className="size-[18px] shrink-0 text-primary transition-transform group-hover:scale-110" aria-hidden="true" />
                  <span className="text-sm font-medium text-foreground transition-colors group-hover:text-primary">
                    {CONTACT_PHONE}
                  </span>
                </a>

                <div className="flex items-center gap-3.5">
                  <MapPin className="size-[18px] shrink-0 text-primary" aria-hidden="true" />
                  <span className="text-sm font-medium text-foreground">{CONTACT_LOCATION}</span>
                </div>
              </div>

              {/* Desktop Direct Channels (plain containerless icons only) */}
              <div className="mt-8 hidden flex-wrap items-center gap-5 lg:flex">
                <button
                  type="button"
                  onClick={() => setMessengerOpen(true)}
                  aria-label="Chat with me on Messenger"
                  title="Messenger"
                  className="inline-flex items-center justify-center p-1 text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
                >
                  <span className="relative flex items-center">
                    <MessengerIcon outline className="size-[19px]" />
                    <span
                      aria-hidden="true"
                      className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-sky-500 ring-[1.5px] ring-background dark:bg-cyan-400"
                    />
                  </span>
                </button>
                {SOCIAL_LINKS.map((social) => (
                  <a
                    key={social.label}
                    href={social.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={social.label}
                    title={social.label}
                    className="inline-flex items-center justify-center p-1 text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
                  >
                    <social.icon className="size-[19px]" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </motion.div>

            {/* Right Column: Elevated Form Surface (matches redesigned chatbot surface) */}
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.75, delay: 0.08 }}
              viewport={{ once: true }}
              className="lg:col-span-7"
            >
              <div
                className="relative overflow-hidden rounded-[20px] border border-[var(--modal-btn-border)] bg-white p-5 shadow-[0_20px_44px_-18px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.9)] dark:bg-[#020617] dark:shadow-[0_24px_56px_-18px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.06)] sm:p-7 lg:p-8"
                style={{
                  backgroundImage:
                    "radial-gradient(ellipse 80% 42% at 50% -15%, hsl(var(--primary) / 0.12), transparent 72%)",
                }}
              >
                <form onSubmit={handleSubmit} className="relative space-y-4 sm:space-y-5" noValidate>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
                    <div className="space-y-1.5">
                      <label htmlFor="contact-name" className="block text-xs font-medium text-muted-foreground">
                        Name
                      </label>
                      <Input
                        id="contact-name"
                        autoComplete="name"
                        placeholder="Your name"
                        value={formData.name}
                        onChange={(e) => handleInputChange("name", e.target.value)}
                        aria-invalid={Boolean(errors.name)}
                        className={cn(inputBase, errors.name && "border-destructive/60")}
                      />
                      {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="contact-email" className="block text-xs font-medium text-muted-foreground">
                        Email
                      </label>
                      <Input
                        id="contact-email"
                        type="email"
                        autoComplete="email"
                        placeholder="you@email.com"
                        value={formData.email}
                        onChange={(e) => handleInputChange("email", e.target.value)}
                        aria-invalid={Boolean(errors.email)}
                        className={cn(inputBase, errors.email && "border-destructive/60")}
                      />
                      {errors.email && <p className="text-xs text-destructive">{errors.email}</p>}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="contact-subject" className="block text-xs font-medium text-muted-foreground">
                      Subject
                    </label>
                    <Input
                      id="contact-subject"
                      placeholder="Project inquiry, collaboration, or hello"
                      value={formData.subject}
                      onChange={(e) => handleInputChange("subject", e.target.value)}
                      aria-invalid={Boolean(errors.subject)}
                      className={cn(inputBase, errors.subject && "border-destructive/60")}
                    />
                    {errors.subject && <p className="text-xs text-destructive">{errors.subject}</p>}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="contact-message" className="block text-xs font-medium text-muted-foreground">
                      Message
                    </label>
                    <Textarea
                      id="contact-message"
                      placeholder="Tell me about what you're building…"
                      rows={5}
                      value={formData.message}
                      onChange={(e) => handleInputChange("message", e.target.value)}
                      aria-invalid={Boolean(errors.message)}
                      className={cn(
                        "min-h-[7.5rem] resize-none rounded-[10px] border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] text-sm text-foreground placeholder:text-muted-foreground/75 transition-[border-color,box-shadow] focus-visible:border-primary/60 focus-visible:ring-[3px] focus-visible:ring-primary/15 focus-visible:ring-offset-0",
                        errors.message && "border-destructive/60",
                      )}
                    />
                    {errors.message && <p className="text-xs text-destructive">{errors.message}</p>}
                  </div>

                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="h-12 w-full rounded-xl bg-primary text-sm font-semibold text-primary-foreground shadow-sm transition-[filter,transform] hover:bg-primary hover:brightness-110 active:scale-[0.99] sm:text-[15px]"
                  >
                    {isSubmitting ? (
                      <span className="flex items-center gap-2">
                        <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground" />
                        Sending…
                      </span>
                    ) : submitStatus === "success" ? (
                      <span className="flex items-center gap-2">
                        <CheckCircle className="size-4" aria-hidden="true" />
                        Message Sent
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        Send Message
                        <Send className="size-4" aria-hidden="true" />
                      </span>
                    )}
                  </Button>

                  <p className="text-center text-xs text-muted-foreground">
                    Your details are used only to reply to you. See the{" "}
                    <Link to="/privacy" className="underline underline-offset-4 transition-colors hover:text-foreground">
                      Privacy Policy
                    </Link>
                    .
                  </p>

                  {submitStatus === "error" && (
                    <p role="alert" className="flex items-center justify-center gap-2 text-sm text-destructive">
                      <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                      Your message couldn't be sent. Please try again or email me directly.
                    </p>
                  )}
                </form>
              </div>
            </motion.div>

            {/* Mobile Social Icons (horizontal row below form) */}
            <div className="flex items-center justify-center gap-6 pt-1 lg:hidden">
              <button
                type="button"
                onClick={() => setMessengerOpen(true)}
                aria-label="Chat with me on Messenger"
                title="Messenger"
                className="inline-flex items-center justify-center rounded-sm p-1 text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="relative flex items-center">
                  <MessengerIcon outline className="size-[19px]" />
                  <span
                    aria-hidden="true"
                    className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-sky-500 ring-[1.5px] ring-background dark:bg-cyan-400"
                  />
                </span>
              </button>
              {SOCIAL_LINKS.map((social) => (
                <a
                  key={social.label}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={social.label}
                  title={social.label}
                  className="inline-flex items-center justify-center rounded-sm p-1 text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <social.icon className="size-[19px]" aria-hidden="true" />
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>

      <MessengerChat open={messengerOpen} onOpenChange={setMessengerOpen} trigger={null} />
    </section>
  );
}
