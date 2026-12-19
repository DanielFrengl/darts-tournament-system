import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/PageHeader";
import { NewTournamentForm } from "@/components/admin/NewTournamentForm";
import { createTournamentAndRedirect } from "./actions";

export default function NewTournamentPage() {
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <Button
          variant="ghost"
          size="sm"
          render={
            <Link href="/admin/tournaments">
              <ArrowLeft className="mr-1 h-4 w-4" /> Zpět na turnaje
            </Link>
          }
        />
      </div>
      <PageHeader
        title="Nový turnaj"
        description="Krok 1 ze 3: Konfigurace · 2. Hráči · 3. Spustit"
      />
      <Card>
        <CardHeader>
          <CardTitle>Konfigurace</CardTitle>
        </CardHeader>
        <CardContent>
          <NewTournamentForm action={createTournamentAndRedirect} />
        </CardContent>
      </Card>
    </div>
  );
}
