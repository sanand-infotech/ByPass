"use client";

import { guarded } from "@/lib/client/guard-action";

import { useState } from "react";
import { useAppRouter } from "@/hooks/use-app-router";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import Link from "next/link";
import { CalendarPlus, Check, Copy, Loader2, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TripCreateDialog } from "@/components/trips/trip-create-dialog";
import { createPassenger } from "@/lib/actions/passengers";
import type { DriverOption } from "@/lib/data/trips";
import {
  passengerFormSchema,
  PASSENGER_FORM_DEFAULTS,
  type PassengerFormValues,
} from "@/lib/validations/passenger";

export function PassengerAddDialog({
  trigger,
  canBook = false,
  drivers = [],
  today,
}: {
  trigger: React.ReactNode;
  /** Show "Book trip" after adding (dispatch permission). */
  canBook?: boolean;
  drivers?: DriverOption[];
  today?: string;
}) {
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    phone: string;
    name: string;
    passengerId: number | null;
  } | null>(null);
  const [bookFor, setBookFor] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const form = useForm<PassengerFormValues>({
    resolver: zodResolver(passengerFormSchema),
    defaultValues: PASSENGER_FORM_DEFAULTS,
  });

  async function onSubmit(values: PassengerFormValues) {
    setSubmitting(true);
    setFormError(null);
    const result = await guarded(createPassenger)(values);
    setSubmitting(false);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    setCreated({
      phone: result.phone,
      name: result.name,
      passengerId: result.passengerId,
    });
    router.refresh();
  }

  function close(next: boolean) {
    setOpen(next);
    if (!next) {
      form.reset(PASSENGER_FORM_DEFAULTS);
      setFormError(null);
      setCreated(null);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={close}>
        <DialogTrigger asChild>{trigger}</DialogTrigger>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          {created ? (
            <>
              <DialogHeader>
                <DialogTitle>Passenger added</DialogTitle>
                <DialogDescription>
                  <span className="text-foreground font-semibold">
                    {created.name}
                  </span>{" "}
                  is now in your passengers list. They sign in with their phone
                  number, no password needed.
                </DialogDescription>
              </DialogHeader>
              <div className="bg-muted flex items-center gap-2 rounded-lg border p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-muted-foreground text-xs">Name</p>
                  <p className="truncate text-sm font-semibold">
                    {created.name}
                  </p>
                  <p className="text-muted-foreground mt-2 text-xs">Phone</p>
                  <p className="truncate font-mono text-sm">{created.phone}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => {
                    navigator.clipboard.writeText(created.phone);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? (
                    <Check className="size-4" />
                  ) : (
                    <Copy className="size-4" />
                  )}
                </Button>
              </div>
              <DialogFooter>
                {created.passengerId ? (
                  <Button variant="outline" asChild>
                    <Link href={`/passengers/${created.passengerId}`}>
                      <UserRound className="size-4" />
                      View passenger
                    </Link>
                  </Button>
                ) : null}
                {canBook && created.passengerId && today ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      const id = created.passengerId;
                      close(false);
                      setBookFor(id);
                    }}
                  >
                    <CalendarPlus className="size-4" />
                    Book trip
                  </Button>
                ) : null}
                <Button onClick={() => close(false)}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Add Passenger</DialogTitle>
                <DialogDescription>
                  Add a passenger to this organization.
                </DialogDescription>
              </DialogHeader>

              <Form {...form}>
                <form
                  onSubmit={form.handleSubmit(onSubmit)}
                  className="grid gap-4"
                >
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="firstName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>First Name</FormLabel>
                          <FormControl>
                            <Input {...field} disabled={submitting} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="lastName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Last Name</FormLabel>
                          <FormControl>
                            <Input {...field} disabled={submitting} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="email"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Email (optional)</FormLabel>
                          <FormControl>
                            <Input
                              type="email"
                              {...field}
                              disabled={submitting}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="mobile"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Phone Number</FormLabel>
                          <FormControl>
                            <Input
                              type="tel"
                              placeholder="+1 555 555 5555"
                              {...field}
                              disabled={submitting}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="clientCode"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Client Code</FormLabel>
                          <FormControl>
                            <Input {...field} disabled={submitting} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="dob"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Date of Birth</FormLabel>
                          <FormControl>
                            <Input
                              type="date"
                              {...field}
                              disabled={submitting}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="comment"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Comment</FormLabel>
                        <FormControl>
                          <Textarea rows={2} {...field} disabled={submitting} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="street"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Street</FormLabel>
                          <FormControl>
                            <Input {...field} disabled={submitting} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="city"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>City</FormLabel>
                          <FormControl>
                            <Input {...field} disabled={submitting} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="state"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>State</FormLabel>
                          <FormControl>
                            <Input {...field} disabled={submitting} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="zipcode"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Zipcode</FormLabel>
                          <FormControl>
                            <Input {...field} disabled={submitting} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  {formError ? (
                    <p className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
                      {formError}
                    </p>
                  ) : null}

                  <DialogFooter>
                    <Button type="submit" disabled={submitting}>
                      {submitting ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Adding…
                        </>
                      ) : (
                        "Add Passenger"
                      )}
                    </Button>
                  </DialogFooter>
                </form>
              </Form>
            </>
          )}
        </DialogContent>
      </Dialog>
      {bookFor && today ? (
        <TripCreateDialog
          key={bookFor}
          drivers={drivers}
          defaultDate={today}
          passengerId={bookFor}
          autoOpen
          onClosed={() => setBookFor(null)}
        />
      ) : null}
    </>
  );
}
