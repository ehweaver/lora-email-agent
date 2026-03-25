import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, LogOut, Mail, Send, Settings, Sparkles, Upload, User } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { generateDraft, submitFeedback, getContext, updateContext, importContext, type OutreachRequest, type CompanyContext } from "@/lib/api";
import { getUser, logout, type UserProfile } from "@/lib/auth";
import ExcelUpload from "@/components/ExcelUpload";

type Page = "compose" | "settings" | "draft";

const formSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(100),
  lastName: z.string().trim().min(1, "Last name is required").max(100),
  company: z.string().trim().min(1, "Company is required").max(200),
  email: z.string().trim().email("Invalid email address").max(255),
});

type FormValues = z.infer<typeof formSchema>;

const Index = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [page, setPage] = useState<Page>("compose");
  const [draft, setDraft] = useState<string | null>(null);
  const [contactInfo, setContactInfo] = useState<OutreachRequest | null>(null);
  const [feedback, setFeedback] = useState("");
  const [loading, setLoading] = useState(false);
  const [context, setContext] = useState<CompanyContext | null>(null);
  const [savingContext, setSavingContext] = useState(false);
  const [rawImport, setRawImport] = useState("");
  const [importing, setImporting] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    const u = getUser();
    if (!u) {
      navigate("/login");
    } else {
      setUser(u);
      getContext(u.username).then(setContext).catch(() => {});
    }
  }, [navigate]);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { firstName: "", lastName: "", company: "", email: "" },
  });

  const onGenerate = async (values: FormValues) => {
    setLoading(true);
    const contact: OutreachRequest = { firstName: values.firstName, lastName: values.lastName, company: values.company, email: values.email, username: user!.username };
    try {
      const res = await generateDraft(contact);
      setDraft(res.draft);
      setContactInfo(contact);
      setPage("draft");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Could not generate draft. Is the backend running?";
      toast({ title: "Error", description: message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const onFeedback = async () => {
    if (!feedback.trim() || !contactInfo || !draft) return;
    setLoading(true);
    try {
      const res = await submitFeedback({
        ...contactInfo,
        currentDraft: draft,
        feedback: feedback.trim(),
      });
      setDraft(res.draft);
      setFeedback("");
      toast({ title: "Draft updated", description: "The agent revised the email based on your feedback." });
    } catch {
      toast({ title: "Error", description: "Could not submit feedback.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const onSaveContext = async () => {
    if (!context || !user) return;
    setSavingContext(true);
    try {
      const updated = await updateContext(user.username, context);
      setContext(updated);
      toast({ title: "Saved", description: "Company context updated. Future emails will use these settings." });
    } catch {
      toast({ title: "Error", description: "Could not save context.", variant: "destructive" });
    } finally {
      setSavingContext(false);
    }
  };

  const onImportContext = async () => {
    if (!rawImport.trim() || !user) return;
    setImporting(true);
    try {
      const updated = await importContext(user.username, rawImport.trim());
      setContext(updated);
      setRawImport("");
      toast({ title: "Context updated", description: "AI extracted company info and updated your context." });
    } catch {
      toast({ title: "Error", description: "Could not process the import. Try again.", variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  const onReset = () => {
    setDraft(null);
    setContactInfo(null);
    setFeedback("");
    form.reset();
    setPage("compose");
  };

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  if (!user) return null;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Top bar */}
      <header className="border-b border-border">
        <div className="flex items-center justify-between px-4 py-3">
          <h1 className="text-lg font-semibold text-foreground">Outreach Agent</h1>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <User className="h-4 w-4" /> {user.username}
            </span>
            <Button variant="ghost" size="sm" onClick={handleLogout}>
              <LogOut className="h-4 w-4" /> Sign Out
            </Button>
          </div>
        </div>
        {/* Nav bar */}
        <nav className="flex gap-1 px-4 pb-2">
          <Button
            variant={page === "compose" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => { if (page === "draft") { onReset(); } else { setPage("compose"); } }}
          >
            <Mail className="h-4 w-4 mr-1" /> Compose
          </Button>
          <Button
            variant={page === "settings" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setPage("settings")}
          >
            <Settings className="h-4 w-4 mr-1" /> Settings
          </Button>
        </nav>
      </header>

      <div className="flex flex-1 items-start justify-center p-4 pt-8">
        <div className="w-full max-w-2xl space-y-6">

          {/* SETTINGS PAGE */}
          {page === "settings" && context ? (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Import Company Info</CardTitle>
                  <CardDescription>
                    Paste your website copy, about page, pitch deck text, or any raw company info.
                    AI will extract what's useful and update your context.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Textarea
                    value={rawImport}
                    onChange={(e) => setRawImport(e.target.value)}
                    className="min-h-[150px]"
                    placeholder={"Paste anything here — website copy, about page, investor memo, pitch notes...\n\nThe AI will pull out what matters for cold outreach and merge it into your company context."}
                  />
                  <Button onClick={onImportContext} disabled={importing || !rawImport.trim()} className="w-full">
                    {importing ? <Loader2 className="animate-spin" /> : <Upload className="h-4 w-4" />}
                    {importing ? "Processing…" : "Import & Update Context"}
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Company Context</CardTitle>
                  <CardDescription>This information is used to personalize all outreach emails. Edit directly or use the import above.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Company Name</label>
                      <Input
                        value={context.company_name}
                        onChange={(e) => setContext({ ...context, company_name: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Sender Signature</label>
                      <Input
                        value={context.sender}
                        onChange={(e) => setContext({ ...context, sender: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Company Description</label>
                    <Textarea
                      value={context.description}
                      onChange={(e) => setContext({ ...context, description: e.target.value })}
                      className="min-h-[150px]"
                      placeholder="Describe your company, what you do, key proof points, target market..."
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Outreach Instructions</label>
                    <Textarea
                      value={context.outreach_instructions}
                      onChange={(e) => setContext({ ...context, outreach_instructions: e.target.value })}
                      className="min-h-[150px]"
                      placeholder="How should the AI write emails? Tone, length, structure..."
                    />
                  </div>
                  <Button onClick={onSaveContext} disabled={savingContext} className="w-full">
                    {savingContext ? <Loader2 className="animate-spin" /> : null}
                    {savingContext ? "Saving…" : "Save Context"}
                  </Button>
                </CardContent>
              </Card>
            </div>

          /* COMPOSE PAGE */
          ) : page === "compose" ? (
            <Tabs defaultValue="single" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="single">Single Contact</TabsTrigger>
                <TabsTrigger value="bulk">Bulk Upload</TabsTrigger>
              </TabsList>

              <TabsContent value="single">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Contact Details</CardTitle>
                    <CardDescription>Enter the recipient's information to generate a draft email.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Form {...form}>
                      <form onSubmit={form.handleSubmit(onGenerate)} className="space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <FormField control={form.control} name="firstName" render={({ field }) => (
                            <FormItem>
                              <FormLabel>First Name</FormLabel>
                              <FormControl><Input placeholder="Jane" {...field} /></FormControl>
                              <FormMessage />
                            </FormItem>
                          )} />
                          <FormField control={form.control} name="lastName" render={({ field }) => (
                            <FormItem>
                              <FormLabel>Last Name</FormLabel>
                              <FormControl><Input placeholder="Doe" {...field} /></FormControl>
                              <FormMessage />
                            </FormItem>
                          )} />
                        </div>
                        <FormField control={form.control} name="company" render={({ field }) => (
                          <FormItem>
                            <FormLabel>Company</FormLabel>
                            <FormControl><Input placeholder="Acme Inc." {...field} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                        <FormField control={form.control} name="email" render={({ field }) => (
                          <FormItem>
                            <FormLabel>Email</FormLabel>
                            <FormControl><Input type="email" placeholder="jane@acme.com" {...field} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                        <Button type="submit" className="w-full" disabled={loading}>
                          {loading ? <Loader2 className="animate-spin" /> : <Sparkles />}
                          {loading ? "Generating…" : "Generate Email"}
                        </Button>
                      </form>
                    </Form>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="bulk">
                <ExcelUpload username={user.username} onDraftGenerated={(contact, draftText) => {
                  setDraft(draftText);
                  setContactInfo(contact);
                  setPage("draft");
                }} />
              </TabsContent>
            </Tabs>

          /* DRAFT PAGE */
          ) : page === "draft" && draft ? (
            <>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <div>
                    <CardTitle className="text-lg">Draft Email</CardTitle>
                    <CardDescription>
                      To: {contactInfo?.firstName} {contactInfo?.lastName} ({contactInfo?.email})
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="whitespace-pre-wrap rounded-md border border-border bg-muted/50 p-4 text-sm leading-relaxed text-foreground">
                    {draft}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Refine</CardTitle>
                  <CardDescription>Give the agent feedback to improve the draft.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Textarea
                    placeholder="e.g. Make it shorter and more casual…"
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    className="min-h-[100px]"
                    maxLength={2000}
                  />
                  <Button onClick={onFeedback} disabled={loading || !feedback.trim()} className="w-full">
                    {loading ? <Loader2 className="animate-spin" /> : <Send />}
                    {loading ? "Revising…" : "Send Feedback"}
                  </Button>
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default Index;
