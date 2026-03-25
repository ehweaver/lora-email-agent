import { useRef, useState } from "react";
import { FileSpreadsheet, Loader2, Upload, CheckCircle2, XCircle } from "lucide-react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { generateDraft, type OutreachRequest } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

interface RowResult {
  contact: OutreachRequest;
  draft?: string;
  error?: string;
}

interface ExcelUploadProps {
  username: string;
  onDraftGenerated: (contact: OutreachRequest, draft: string) => void;
}

const ExcelUpload = ({ username, onDraftGenerated }: ExcelUploadProps) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [results, setResults] = useState<RowResult[]>([]);
  const { toast } = useToast();

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data);
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, string>>(sheet);

      if (!rows.length) {
        toast({ title: "Empty file", description: "No rows found in the spreadsheet.", variant: "destructive" });
        return;
      }

      // Normalize column names
      const contacts: OutreachRequest[] = rows.map((row) => {
        const keys = Object.keys(row);
        const find = (targets: string[]) =>
          row[keys.find((k) => targets.includes(k.toLowerCase().trim())) || ""] || "";
        return {
          firstName: find(["firstname", "first name", "first_name", "first"]),
          lastName: find(["lastname", "last name", "last_name", "last"]),
          company: find(["company", "organization", "org"]),
          email: find(["email", "e-mail", "email address"]),
          username,
        };
      }).filter((c) => c.firstName && c.email);

      if (!contacts.length) {
        toast({ title: "No valid rows", description: "Ensure columns: firstName, lastName, company, email.", variant: "destructive" });
        return;
      }

      setProcessing(true);
      setResults([]);

      const newResults: RowResult[] = [];
      for (const contact of contacts) {
        try {
          const res = await generateDraft(contact);
          newResults.push({ contact, draft: res.draft });
          onDraftGenerated(contact, res.draft);
        } catch {
          newResults.push({ contact, error: "Failed" });
        }
        setResults([...newResults]);
      }

      toast({ title: "Bulk complete", description: `${newResults.filter((r) => r.draft).length}/${contacts.length} drafts generated.` });
    } catch {
      toast({ title: "Error", description: "Could not read the file.", variant: "destructive" });
    } finally {
      setProcessing(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5" /> Bulk Upload
        </CardTitle>
        <CardDescription>Upload an Excel/CSV with columns: firstName, lastName, company, email</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleFile} className="hidden" />
        <Button variant="outline" className="w-full" onClick={() => fileRef.current?.click()} disabled={processing}>
          {processing ? <Loader2 className="animate-spin" /> : <Upload className="h-4 w-4" />}
          {processing ? "Processing…" : "Choose File"}
        </Button>

        {results.length > 0 && (
          <div className="max-h-48 overflow-y-auto space-y-1 rounded-md border border-border p-2 text-sm">
            {results.map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                {r.draft ? <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" /> : <XCircle className="h-4 w-4 text-destructive shrink-0" />}
                <span className="truncate text-foreground">
                  {r.contact.firstName} {r.contact.lastName} — {r.contact.email}
                </span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default ExcelUpload;
